const { Events, EmbedBuilder } = require('discord.js');
const { db, getGuildConfig, getAutomodConfig } = require('../database/db');
const { processTemplate } = require('../utils/template');

const joinTracker = new Map();
const RAID_JOIN_COUNT = 10;
const RAID_WINDOW_MS = 10000;
const DEFAULT_WELCOME = '👋 Welcome {user.mention} to **{server}**! You are member #{membercount}.';

module.exports = {
  name: Events.GuildMemberAdd,
  async execute(member) {
    const guildId = member.guild.id;
    const config = getGuildConfig(guildId);
    const automod = getAutomodConfig(guildId);

    // Raid protection
    if (automod.raidprotection) {
      const now = Date.now();
      const joins = joinTracker.get(guildId) || [];
      joins.push(now);
      const recent = joins.filter(t => now - t < RAID_WINDOW_MS);
      joinTracker.set(guildId, recent);
      if (recent.length >= RAID_JOIN_COUNT) {
        await member.kick('Auto-mod: raid protection').catch(() => {});
        return;
      }
    }

    // Welcome message using custom template
    if (config?.welcome_channel) {
      const ch = member.guild.channels.cache.get(config.welcome_channel);
      if (ch) {
        const template = config.welcome_message || DEFAULT_WELCOME;
        const text = processTemplate(template, {
          'user.mention': `<@${member.user.id}>`,
          user: member.user.username,
          server: member.guild.name,
          membercount: member.guild.memberCount,
        });
        const embed = new EmbedBuilder().setColor(0x57f287)
          .setDescription(text)
          .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
          .setTimestamp();
        await ch.send({ embeds: [embed] }).catch(() => {});
      }
    }

    // Autorole
    if (config?.autorole_id) {
      const role = member.guild.roles.cache.get(config.autorole_id);
      if (role) await member.roles.add(role).catch(() => {});
    }
  },
};
