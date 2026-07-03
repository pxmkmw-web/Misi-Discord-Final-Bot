const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { db, getLevelConfig } = require('../../database/db');
const { successEmbed, errorEmbed } = require('../../utils/permissions');
const pending = require('../../utils/awaitingMessage');

const DEFAULT = '🎉 {user.mention} just leveled up to **Level {level}**! Congratulations!';

module.exports = {
  data: new SlashCommandBuilder()
    .setName('levelmessage')
    .setDescription('Configure the level-up message')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(s => s.setName('set').setDescription('Your next message becomes the level-up template'))
    .addSubcommand(s => s.setName('edit').setDescription('Edit the current level-up message (same as set — your next message replaces it)'))
    .addSubcommand(s => s.setName('remove').setDescription('Remove the custom level-up message and restore the default'))
    .addSubcommand(s => s.setName('preview').setDescription('Preview the current level-up message')),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guild.id;
    const cfg = getLevelConfig(guildId);

    if (sub === 'set' || sub === 'edit') {
      // For 'edit', warn if no custom message is set yet
      if (sub === 'edit' && !cfg?.level_message) {
        return interaction.reply({ embeds: [errorEmbed('No custom level-up message is set yet. Use `/levelmessage set` to create one first.')], ephemeral: true });
      }
      pending.set(`${guildId}:${interaction.user.id}`, { type: 'levelMessage' });
      return interaction.reply({
        embeds: [{
          color: 0x5865f2,
          title: sub === 'edit' ? '✏️ Edit Level Message' : '📝 Set Level Message',
          description: `Your **next message** will ${sub === 'edit' ? 'replace the current' : 'become the'} level-up message.\n\n**Current message:**\n${cfg?.level_message || DEFAULT}\n\n**Available variables:**\n\`{user.mention}\` — pings the user\n\`{user}\` — username\n\`{level}\` — the new level\n\nType \`cancel\` to abort.`,
        }],
        ephemeral: true,
      });
    }

    if (sub === 'remove') {
      if (!cfg?.level_message) {
        return interaction.reply({ embeds: [errorEmbed('There is no custom level-up message to remove. The default is already active.')], ephemeral: true });
      }
      db.prepare('UPDATE level_config SET level_message = NULL WHERE guild_id = ?').run(guildId);
      return interaction.reply({ embeds: [successEmbed(`Custom level-up message removed. Reverted to default:\n*${DEFAULT}*`)] });
    }

    if (sub === 'preview') {
      const msg = cfg?.level_message || DEFAULT;
      const isCustom = !!cfg?.level_message;
      return interaction.reply({
        embeds: [
          {
            color: 0x5865f2,
            title: '📋 Level-Up Message',
            description: `**Template** (${isCustom ? 'custom' : 'default'}):\n\`\`\`${msg}\`\`\``,
          },
          {
            color: 0x57f287,
            title: '👁️ Preview',
            description: msg
              .replaceAll('{user.mention}', `<@${interaction.user.id}>`)
              .replaceAll('{user}', interaction.user.username)
              .replaceAll('{level}', '5'),
          },
        ],
        ephemeral: true,
      });
    }
  },
};
