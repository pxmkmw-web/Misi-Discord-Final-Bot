const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');
const { db, getGuildConfig } = require('../../database/db');
const { successEmbed, errorEmbed } = require('../../utils/permissions');
const pending = require('../../utils/awaitingMessage');

const DEFAULT = '👋 Welcome {user.mention} to **{server}**! You are member #{membercount}.';

module.exports = {
  data: new SlashCommandBuilder()
    .setName('welcomemessage')
    .setDescription('Configure the welcome message')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(s => s.setName('set').setDescription('Your next message becomes the welcome message template'))
    .addSubcommand(s => s.setName('edit').setDescription('Edit the current welcome message (your next message replaces it)'))
    .addSubcommand(s => s.setName('remove').setDescription('Remove the custom welcome message and restore the default'))
    .addSubcommand(s => s.setName('preview').setDescription('Preview the current welcome message'))
    .addSubcommand(s => s.setName('channel')
      .setDescription('Set the welcome channel')
      .addChannelOption(o => o.setName('channel').setDescription('Channel for welcome messages').addChannelTypes(ChannelType.GuildText).setRequired(true))),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guild.id;
    const cfg = getGuildConfig(guildId);

    if (sub === 'set' || sub === 'edit') {
      if (sub === 'edit' && !cfg?.welcome_message) {
        return interaction.reply({ embeds: [errorEmbed('No custom welcome message is set yet. Use `/welcomemessage set` to create one first.')], ephemeral: true });
      }
      pending.set(`${guildId}:${interaction.user.id}`, { type: 'welcomeMessage' });
      return interaction.reply({
        embeds: [{
          color: 0x57f287,
          title: sub === 'edit' ? '✏️ Edit Welcome Message' : '📝 Set Welcome Message',
          description: `Your **next message** will ${sub === 'edit' ? 'replace the current' : 'become the'} welcome message.\n\n**Current message:**\n${cfg?.welcome_message || DEFAULT}\n\n**Available variables:**\n\`{user.mention}\` — pings the new member\n\`{user}\` — their username\n\`{server}\` — server name\n\`{membercount}\` — member count\n\nType \`cancel\` to abort.`,
        }],
        ephemeral: true,
      });
    }

    if (sub === 'remove') {
      if (!cfg?.welcome_message) {
        return interaction.reply({ embeds: [errorEmbed('There is no custom welcome message to remove. The default is already active.')], ephemeral: true });
      }
      db.prepare('UPDATE guild_config SET welcome_message = NULL WHERE guild_id = ?').run(guildId);
      return interaction.reply({ embeds: [successEmbed(`Custom welcome message removed. Reverted to default:\n*${DEFAULT}*`)] });
    }

    if (sub === 'preview') {
      const msg = cfg?.welcome_message || DEFAULT;
      const ch = cfg?.welcome_channel ? `<#${cfg.welcome_channel}>` : '❌ Not set — use `/welcomemessage channel`';
      return interaction.reply({
        embeds: [
          {
            color: 0x57f287,
            title: '📋 Welcome Message',
            fields: [
              { name: 'Channel', value: ch, inline: true },
              { name: 'Type', value: cfg?.welcome_message ? 'Custom' : 'Default', inline: true },
              { name: 'Template', value: `\`\`\`${msg}\`\`\`` },
            ],
          },
          {
            color: 0x57f287,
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
      db.prepare('UPDATE guild_config SET welcome_channel = ? WHERE guild_id = ?').run(channel.id, guildId);
      return interaction.reply({ embeds: [successEmbed(`Welcome messages will be sent in ${channel}.`)] });
    }
  },
};
