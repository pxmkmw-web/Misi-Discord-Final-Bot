const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { db, getEconomy, getGuildConfig } = require('../../database/db');
const { errorEmbed } = require('../../utils/permissions');

const COOLDOWN_MS = 60 * 60 * 1000;
const JOBS = ['You delivered packages', 'You coded a website', 'You mowed lawns', 'You drove for a taxi service', 'You sold handmade crafts', 'You tutored a student'];

module.exports = {
  data: new SlashCommandBuilder().setName('work').setDescription('Work to earn some coins'),
  async execute(interaction) {
    const guildId = interaction.guild.id;
    const userId = interaction.user.id;
    const currency = getGuildConfig(guildId)?.currency_name || 'coins';
    const cd = db.prepare('SELECT expires_at FROM economy_cooldowns WHERE guild_id = ? AND user_id = ? AND type = ?').get(guildId, userId, 'work');
    if (cd && Date.now() < cd.expires_at) {
      const left = Math.ceil((cd.expires_at - Date.now()) / 1000 / 60);
      return interaction.reply({ embeds: [errorEmbed(`You're tired! Work again in **${left} minute(s)**.`)], ephemeral: true });
    }
    const earned = Math.floor(Math.random() * 301) + 100;
    const job = JOBS[Math.floor(Math.random() * JOBS.length)];
    getEconomy(guildId, userId);
    db.prepare('UPDATE economy SET wallet = wallet + ? WHERE guild_id = ? AND user_id = ?').run(earned, guildId, userId);
    db.prepare('INSERT OR REPLACE INTO economy_cooldowns (guild_id, user_id, type, expires_at) VALUES (?, ?, ?, ?)').run(guildId, userId, 'work', Date.now() + COOLDOWN_MS);
    const embed = new EmbedBuilder().setColor(0x57f287).setTitle('💼 Work Complete!')
      .setDescription(`${job} and earned **${earned} ${currency}**!`);
    await interaction.reply({ embeds: [embed] });
  },
};
