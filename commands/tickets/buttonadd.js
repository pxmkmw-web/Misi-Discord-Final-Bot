const {
  SlashCommandBuilder, PermissionFlagsBits, ModalBuilder,
  TextInputBuilder, TextInputStyle, ActionRowBuilder,
} = require('discord.js');
const { errorEmbed } = require('../../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('buttonadd')
    .setDescription('Add up to 5 ticket-opening buttons to a message')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addStringOption((opt) => opt.setName('messageid').setDescription('The ID of the message (in this channel) to add buttons to').setRequired(true)),

  async execute(interaction) {
    const messageId = interaction.options.getString('messageid');

    const message = await interaction.channel.messages.fetch(messageId).catch(() => null);
    if (!message) {
      return interaction.reply({ embeds: [errorEmbed('Could not find that message in this channel. Run this command in the same channel as the message.')], ephemeral: true });
    }
    if (message.author.id !== interaction.client.user.id) {
      return interaction.reply({ embeds: [errorEmbed('I can only add ticket buttons to messages I sent myself.')], ephemeral: true });
    }

    const existingRows = message.components?.length || 0;
    const existingButtons = message.components?.reduce((n, row) => n + row.components.length, 0) || 0;
    if (existingRows >= 5 || existingButtons >= 25) {
      return interaction.reply({ embeds: [errorEmbed('That message already has the maximum number of buttons (25).')], ephemeral: true });
    }

    const modal = new ModalBuilder()
      .setCustomId(`buttonadd_modal_${messageId}`)
      .setTitle('⚠️ Add Ticket Buttons');

    const rows = [];
    for (let i = 1; i <= 5; i++) {
      rows.push(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId(`button${i}`)
            .setLabel(`Button ${i} Name${i > 1 ? ' (optional)' : ''}`)
            .setStyle(TextInputStyle.Short)
            .setPlaceholder('e.g. Nitro ID 1 Month')
            .setRequired(i === 1)
            .setMaxLength(80)
        )
      );
    }
    modal.addComponents(...rows);

    return interaction.showModal(modal);
  },
};
