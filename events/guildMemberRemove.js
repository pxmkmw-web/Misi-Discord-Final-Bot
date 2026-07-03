const { Events, EmbedBuilder } = require('discord.js');
const { getGuildConfig } = require('../database/db');
const { sendLog } = require('../utils/logger');
const { processTemplate } = require('../utils/template');

const DEFAULT_LEAVE = '👋 **{user}** has left **{server}**.';

module.exports = {
  name: Events.GuildMemberRemove,
  async execute(member) {
    const guildId = member.guild.id;
    const config = getGuildConfig(guildId);

    // Custom leave message
    const leaveChannelId = config?.leave_channel;
    if (leaveChannelId) {
      const ch = member.guild.channels.cache.get(leaveChannelId);
      if (ch) {
        const template = config.leave_message || DEFAULT_LEAVE;
        const text = processTemplate(template, {
          'user.mention': `<@${member.user.id}>`,
          user: member.user.username,
          server: member.guild.name,
          membercount: member.guild.memberCount,
        });
        await ch.send(text).catch(() => {});
      }
    }

    // General log
    const logEmbed = new EmbedBuilder().setColor(0xed4245).setTitle('👋 Member Left')
      .setThumbnail(member.user.displayAvatarURL())
      .addFields(
        { name: 'User', value: `${member.user.tag} (<@${member.user.id}>)`, inline: true },
        { name: 'Joined', value: member.joinedTimestamp ? `<t:${Math.floor(member.joinedTimestamp/1000)}:R>` : 'Unknown', inline: true },
        { name: 'Members', value: `${member.guild.memberCount}`, inline: true }
      ).setTimestamp();
    await sendLog(member.client, guildId, logEmbed);
  },
};
