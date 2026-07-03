const { SlashCommandBuilder } = require('discord.js');
const ms = require('ms');
const { db } = require('../../database/db');
const { errorEmbed, successEmbed } = require('../../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('remindme')
    .setDescription('Set a reminder')
    .addStringOption((opt) => opt.setName('time').setDescription('e.g. 10m, 2h, 1d').setRequired(true))
    .addStringOption((opt) => opt.setName('reminder').setDescription('What to remind you about').setRequired(true)),

  async execute(interaction) {
    const timeStr = interaction.options.getString('time');
    const reminder = interaction.options.getString('reminder');

    const durationMs = ms(timeStr);
    if (!durationMs || durationMs <= 0) {
      return interaction.reply({ embeds: [errorEmbed('Invalid time format. Try `10m`, `2h`, or `1d`.')], ephemeral: true });
    }

    const remindAt = Date.now() + durationMs;
    db.prepare('INSERT INTO reminders (user_id, channel_id, reminder, remind_at) VALUES (?, ?, ?, ?)').run(
      interaction.user.id,
      interaction.channel.id,
      reminder,
      remindAt
    );

    await interaction.reply({
      embeds: [successEmbed(`I'll remind you about "${reminder}" <t:${Math.floor(remindAt / 1000)}:R>.`)],
      ephemeral: true,
    });
  },
};
