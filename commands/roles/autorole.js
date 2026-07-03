const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { db } = require('../../database/db');
const { errorEmbed, successEmbed } = require('../../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('autorole')
    .setDescription('Set a role to be automatically given to new members')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addRoleOption((opt) => opt.setName('role').setDescription('The role to auto-assign (omit to clear)').setRequired(false)),

  async execute(interaction) {
    const role = interaction.options.getRole('role');
    const botMember = interaction.guild.members.me;

    if (role && botMember.roles.highest.position <= role.position) {
      return interaction.reply({ embeds: [errorEmbed('That role is higher than or equal to my highest role — I won\'t be able to assign it.')], ephemeral: true });
    }

    db.prepare(
      'INSERT INTO guild_config (guild_id, autorole_id) VALUES (?, ?) ON CONFLICT(guild_id) DO UPDATE SET autorole_id = excluded.autorole_id'
    ).run(interaction.guild.id, role ? role.id : null);

    await interaction.reply({
      embeds: [successEmbed(role ? `New members will automatically receive ${role}.` : 'Autorole cleared.')],
    });
  },
};
