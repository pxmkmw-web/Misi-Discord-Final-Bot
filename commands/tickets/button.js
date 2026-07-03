const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { db } = require('../../database/db');
const { errorEmbed, successEmbed } = require('../../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('button')
    .setDescription('Manage ticket buttons')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addSubcommand((sub) =>
      sub
        .setName('remove')
        .setDescription('Removes all ticket buttons from a message')
        .addStringOption((opt) => opt.setName('id').setDescription('The ID of the message to remove buttons from').setRequired(true))
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    if (sub !== 'remove') return;

    const messageId = interaction.options.getString('id');
    const message = await interaction.channel.messages.fetch(messageId).catch(() => null);
    if (!message) {
      return interaction.reply({ embeds: [errorEmbed('Could not find that message in this channel.')], ephemeral: true });
    }

    const removed = db.prepare('DELETE FROM ticket_buttons WHERE guild_id = ? AND message_id = ?').run(interaction.guild.id, messageId);

    await message.edit({ components: [] }).catch(() => {});

    if (!removed.changes) {
      return interaction.reply({ embeds: [successEmbed('That message had no ticket buttons registered, but its components have been cleared.')], ephemeral: true });
    }

    return interaction.reply({ embeds: [successEmbed(`Removed ${removed.changes} ticket button(s) from that message.`)], ephemeral: true });
  },
};
