const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');
const { db, getGuildConfig } = require('../../database/db');
const { successEmbed, errorEmbed } = require('../../utils/permissions');
const pending = require('../../utils/awaitingMessage');

const DEFAULT = '👋 **{user}** has left **{server}**.';

module.exports = {
  data: new SlashCommandBuilder()
    .setName('leavemessage')
    .setDescription('Configure the leave message')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(s => s.setName('set').setDescription('Your next message becomes the leave message template'))
    .addSubcommand(s => s.setName('edit').setDescription('Edit the current leave message (your next message replaces it)'))
    .addSubcommand(s => s.setName('remove').setDescription('Remove the custom leave message and restore the default'))
    .addSubcommand(s => s.setName('preview').setDescription('Preview the current leave message'))
    .addSubcommand(s => s.setName('channel')
      .setDescription('Set the channel for leave messages')
      .addChannelOption(o => o.setName('channel').setDescription('Channel for leave messages').addChannelTypes(ChannelType.GuildText).setRequired(true))),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guild.id;
    const cfg = getGuildConfig(guildId);

    if (sub === 'set' || sub === 'edit') {
      if (sub === 'edit' && !cfg?.leave_message) {
        return interaction.reply({ embeds: [errorEmbed('No custom leave message is set yet. Use `/leavemessage set` to create one first.')], ephemeral: true });
      }
      pending.set(`${guildId}:${interaction.user.id}`, { type: 'leaveMessage' });
      return interaction.reply({
        embeds: [{
          color: 0xed4245,
          title: sub === 'edit' ? '✏️ Edit Leave Message' : '📝 Set Leave Message',
          description: `Your **next message** will ${sub === 'edit' ? 'replace the current' : 'become the'} leave message.\n\n**Current message:**\n${cfg?.leave_message || DEFAULT}\n\n**Available variables:**\n\`{user.mention}\` — pings the user\n\`{user}\` — their username\n\`{server}\` — server name\n\`{membercount}\` — member count after they left\n\nType \`cancel\` to abort.`,
        }],
        ephemeral: true,
      });
    }

    if (sub === 'remove') {
      if (!cfg?.leave_message) {
        return interaction.reply({ embeds: [errorEmbed('There is no custom leave message to remove. The default is already active.')], ephemeral: true });
      }
      db.prepare('UPDATE guild_config SET leave_message = NULL WHERE guild_id = ?').run(guildId);
      return interaction.reply({ embeds: [successEmbed(`Custom leave message removed. Reverted to default:\n*${DEFAULT}*`)] });
    }

    if (sub === 'preview') {
      const msg = cfg?.leave_message || DEFAULT;
      const ch = cfg?.leave_channel ? `<#${cfg.leave_channel}>` : '❌ Not set — use `/leavemessage channel`';
      return interaction.reply({
        embeds: [
          {
            color: 0xed4245,
            title: '📋 Leave Message',
            fields: [
              { name: 'Channel', value: ch, inline: true },
              { name: 'Type', value: cfg?.leave_message ? 'Custom' : 'Default', inline: true },
              { name: 'Template', value: `\`\`\`${msg}\`\`\`` },
            ],
          },
          {
            color: 0xed4245,
            title: '👁️ Preview',
            description: msg
              .replaceAll('{user.mention}', `<@${interaction.user.id}>`)
              .replaceAll('{user}', interaction.user.username)
              .replaceAll('{server}', interaction.guild.name)
              .replaceAll('{membercount}', interaction.guild.memberCount),
          },
        ],
        ephemeral: true,
      });
    }

    if (sub === 'channel') {
      const channel = interaction.options.getChannel('channel');
      db.prepare('INSERT OR IGNORE INTO guild_config (guild_id) VALUES (?)').run(guildId);
      db.prepare('UPDATE guild_config SET leave_channel = ? WHERE guild_id = ?').run(channel.id, guildId);
      return interaction.reply({ embeds: [successEmbed(`Leave messages will be sent in ${channel}.`)] });
    }
  },
};
