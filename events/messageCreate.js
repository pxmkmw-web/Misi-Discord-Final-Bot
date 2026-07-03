const { Events } = require('discord.js');
const { db, getAutomodConfig, getGuildConfig, getLevelConfig, xpForLevel } = require('../database/db');
const { BUILT_IN_BAD_WORDS } = require('../utils/badWords');
const pending = require('../utils/awaitingMessage');

const spamTracker = new Map();
const SPAM_THRESHOLD = 5;
const SPAM_WINDOW_MS = 3000;
const URL_REGEX = /https?:\/\/[^\s]+/i;
const INVITE_REGEX = /discord\.gg\/|discord\.com\/invite\//i;

module.exports = {
  name: Events.MessageCreate,
  async execute(message) {
    if (message.author.bot || !message.guild) return;

    const guildId = message.guild.id;
    const userId = message.author.id;
    const member = message.member || await message.guild.members.fetch(userId).catch(() => null);

    // ── Bypass role check ────────────────────────────────────────────
    const cfg = getGuildConfig(guildId);
    const hasBypass = cfg?.bypass_role_id && member?.roles?.cache?.has(cfg.bypass_role_id);

    // ================================================================
    // PENDING "next message" capture (levelmessage, welcomemessage, leavemessage)
    // ================================================================
    const pendingKey = `${guildId}:${userId}`;
    if (pending.has(pendingKey)) {
      const { type } = pending.get(pendingKey);
      pending.delete(pendingKey);

      if (message.content.toLowerCase() === 'cancel') {
        await message.reply({ content: '❌ Setup cancelled.', allowedMentions: { repliedUser: false } });
        return;
      }

      const content = message.content;

      if (type === 'levelMessage') {
        db.prepare('INSERT OR IGNORE INTO level_config (guild_id) VALUES (?)').run(guildId);
        db.prepare('UPDATE level_config SET level_message = ? WHERE guild_id = ?').run(content, guildId);
        await message.reply({ content: `✅ Level-up message set!\n**Preview:** ${content.replaceAll('{user.mention}', `<@${userId}>`).replaceAll('{user}', message.author.username).replaceAll('{level}', '5')}`, allowedMentions: { repliedUser: false } });
      }

      if (type === 'welcomeMessage') {
        db.prepare('INSERT OR IGNORE INTO guild_config (guild_id) VALUES (?)').run(guildId);
        db.prepare('UPDATE guild_config SET welcome_message = ? WHERE guild_id = ?').run(content, guildId);
        await message.reply({ content: `✅ Welcome message set!\n**Preview:** ${content.replaceAll('{user.mention}', `<@${userId}>`).replaceAll('{user}', message.author.username).replaceAll('{server}', message.guild.name)}`, allowedMentions: { repliedUser: false } });
      }

      if (type === 'leaveMessage') {
        db.prepare('INSERT OR IGNORE INTO guild_config (guild_id) VALUES (?)').run(guildId);
        db.prepare('UPDATE guild_config SET leave_message = ? WHERE guild_id = ?').run(content, guildId);
        await message.reply({ content: `✅ Leave message set!\n**Preview:** ${content.replaceAll('{user.mention}', `<@${userId}>`).replaceAll('{user}', message.author.username).replaceAll('{server}', message.guild.name)}`, allowedMentions: { repliedUser: false } });
      }

      return; // don't continue to automod/leveling for this message
    }

    // ================================================================
    // 1. AFK clear
    // ================================================================
    const afkRow = db.prepare('SELECT * FROM afk WHERE user_id = ? AND guild_id = ?').get(userId, guildId);
    if (afkRow) {
      db.prepare('DELETE FROM afk WHERE user_id = ? AND guild_id = ?').run(userId, guildId);
      const msg = await message.channel.send(`👋 Welcome back ${message.author}! I've removed your AFK status.`).catch(() => null);
      if (msg) setTimeout(() => msg.delete().catch(() => {}), 5000);
    }

    // ================================================================
    // 2. AFK ping detection
    // ================================================================
    if (message.mentions.users.size > 0) {
      for (const [mentionedId, mentionedUser] of message.mentions.users) {
        if (afkRow && mentionedId === userId) continue;
        const mentionedAfk = db.prepare('SELECT * FROM afk WHERE user_id = ? AND guild_id = ?').get(mentionedId, guildId);
        if (mentionedAfk) {
          await message.delete().catch(() => {});
          const notice = await message.channel.send(
            `⚠️ **${mentionedUser.username}** is AFK: *${mentionedAfk.reason}* (set <t:${Math.floor(mentionedAfk.set_at/1000)}:R>)\nPlease don't ping them.`
          ).catch(() => null);
          if (notice) setTimeout(() => notice.delete().catch(() => {}), 8000);
          return;
        }
      }
    }

    // ================================================================
    // 3. Auto-moderation (skipped for bypass role users)
    // ================================================================
    if (!hasBypass) {
      const automod = getAutomodConfig(guildId);

      if (automod.antispam) {
        const key = `${guildId}-${userId}`;
        const now = Date.now();
        const entry = spamTracker.get(key) || { count: 0, firstMs: now };
        entry.count = (now - entry.firstMs < SPAM_WINDOW_MS) ? entry.count + 1 : 1;
        if (entry.count === 1) entry.firstMs = now;
        spamTracker.set(key, entry);
        if (entry.count >= SPAM_THRESHOLD) {
          spamTracker.delete(key);
          await message.delete().catch(() => {});
          if (member?.moderatable) await member.timeout(30_000, 'Auto-mod: spam').catch(() => {});
          const w = await message.channel.send(`🚫 ${message.author} — slow down! Auto-muted for 30s.`).catch(() => null);
          if (w) setTimeout(() => w.delete().catch(() => {}), 5000);
          return;
        }
      }

      if (automod.antiinvite && INVITE_REGEX.test(message.content)) {
        await message.delete().catch(() => {});
        const w = await message.channel.send(`🚫 ${message.author} — Discord invite links are not allowed.`).catch(() => null);
        if (w) setTimeout(() => w.delete().catch(() => {}), 5000);
        return;
      }

      if (automod.antilink && URL_REGEX.test(message.content)) {
        const whitelisted = automod.link_whitelist_channel && message.channel.id === automod.link_whitelist_channel;
        if (!whitelisted) {
          await message.delete().catch(() => {});
          const w = await message.channel.send(`🚫 ${message.author} — links are not allowed here.`).catch(() => null);
          if (w) setTimeout(() => w.delete().catch(() => {}), 5000);
          return;
        }
      }

      if (automod.wordfilter) {
        const customWords = db.prepare('SELECT word FROM word_filter_list WHERE guild_id = ?').all(guildId).map(w => w.word);
        const allWords = [...BUILT_IN_BAD_WORDS, ...customWords];
        const lower = message.content.toLowerCase();
        if (allWords.some(w => lower.includes(w))) {
          await message.delete().catch(() => {});
          const warn = await message.channel.send(`🚫 ${message.author} — your message contained a filtered word.`).catch(() => null);
          if (warn) setTimeout(() => warn.delete().catch(() => {}), 5000);
          return;
        }
      }

      if (automod.capsfilter && message.content.length > 10) {
        const letters = message.content.replace(/[^a-zA-Z]/g, '');
        if (letters.length > 5) {
          const upperPct = (message.content.replace(/[^A-Z]/g, '').length / letters.length) * 100;
          if (upperPct >= (automod.caps_threshold || 70)) {
            await message.delete().catch(() => {});
            const w = await message.channel.send(`🚫 ${message.author} — please avoid excessive caps.`).catch(() => null);
            if (w) setTimeout(() => w.delete().catch(() => {}), 5000);
            return;
          }
        }
      }

      if (automod.mentionspam) {
        const count = message.mentions.users.size + message.mentions.roles.size;
        if (count >= (automod.mention_limit || 5)) {
          await message.delete().catch(() => {});
          if (member?.moderatable) await member.timeout(60_000, 'Auto-mod: mention spam').catch(() => {});
          const w = await message.channel.send(`🚫 ${message.author} — mention spam is not allowed.`).catch(() => null);
          if (w) setTimeout(() => w.delete().catch(() => {}), 5000);
          return;
        }
      }
    }

    // ================================================================
    // 4. Auto-responder
    // ================================================================
    const responders = db.prepare('SELECT trigger, response FROM autoresponders WHERE guild_id = ?').all(guildId);
    const lowerContent = message.content.toLowerCase();
    for (const ar of responders) {
      if (lowerContent.includes(ar.trigger)) {
        await message.channel.send(ar.response).catch(() => {});
        break;
      }
    }

    // ================================================================
    // 5. Leveling — +1 XP per message
    // ================================================================
    const levelCfg = getLevelConfig(guildId);
    if (levelCfg.enabled) {
      let row = db.prepare('SELECT * FROM levels WHERE guild_id = ? AND user_id = ?').get(guildId, userId);
      if (!row) {
        db.prepare('INSERT OR IGNORE INTO levels (guild_id, user_id) VALUES (?, ?)').run(guildId, userId);
        row = { xp: 0, level: 0 };
      }
      const newXp = (row.xp || 0) + 1;
      let newLevel = row.level || 0;
      while (xpForLevel(newLevel + 1) <= newXp) newLevel++;
      db.prepare('UPDATE levels SET xp = ?, level = ? WHERE guild_id = ? AND user_id = ?').run(newXp, newLevel, guildId, userId);

      if (newLevel > (row.level || 0)) {
        const DEFAULT_MSG = `🎉 {user.mention} just leveled up to **Level {level}**! Congratulations!`;
        const template = levelCfg.level_message || DEFAULT_MSG;
        const text = template
          .replaceAll('{user.mention}', `<@${userId}>`)
          .replaceAll('{user}', message.author.username)
          .replaceAll('{level}', newLevel);

        const targetChannel = levelCfg.channel_id
          ? message.guild.channels.cache.get(levelCfg.channel_id)
          : message.channel;
        if (targetChannel) await targetChannel.send(text).catch(() => {});
      }
    }
  },
};
