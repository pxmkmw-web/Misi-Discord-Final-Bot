const { Events, EmbedBuilder, ButtonBuilder, ButtonStyle, ActionRowBuilder } = require('discord.js');
const { db } = require('../database/db');
const { successEmbed, errorEmbed } = require('../utils/permissions');
const { createTicket, closeTicketChannel } = require('../utils/tickets');

module.exports = {
  name: Events.InteractionCreate,
  async execute(interaction) {
   try {

    // ── Modal submit — embed create/edit ────────────────────────────
    if (interaction.isModalSubmit()) {
      const id = interaction.customId;

      if (id.startsWith('embed_create_') || id.startsWith('embed_edit_')) {
        const isEdit = id.startsWith('embed_edit_');
        // customId format: embed_create_<name>__<color>
        const rest = id.replace(isEdit ? 'embed_edit_' : 'embed_create_', '');
        const [name, color] = rest.split('__');
        const guildId = interaction.guild.id;

        const title = interaction.fields.getTextInputValue('title');
        const description = interaction.fields.getTextInputValue('description');
        const author = interaction.fields.getTextInputValue('author') || null;
        const footer = interaction.fields.getTextInputValue('footer') || null;
        const tsRaw = interaction.fields.getTextInputValue('timestamp').toLowerCase();
        const has_timestamp = tsRaw === 'yes' ? 1 : 0;

        if (isEdit) {
          db.prepare('UPDATE saved_embeds SET title=?, description=?, author=?, footer=?, has_timestamp=? WHERE guild_id=? AND name=?')
            .run(title, description, author, footer, has_timestamp, guildId, name);
        } else {
          db.prepare('INSERT INTO saved_embeds (guild_id, name, title, description, author, footer, has_timestamp, color) VALUES (?,?,?,?,?,?,?,?)')
            .run(guildId, name, title, description, author, footer, has_timestamp, color);
        }

        // Build a preview
        const embed = new EmbedBuilder().setColor(parseInt(color, 16));
        if (title) embed.setTitle(title);
        if (description) embed.setDescription(description);
        if (author) embed.setAuthor({ name: author });
        if (footer) embed.setFooter({ text: footer });
        if (has_timestamp) embed.setTimestamp();

        return interaction.reply({
          content: `✅ Embed \`${name}\` ${isEdit ? 'updated' : 'saved'}! Use \`/embed send name:${name}\` to post it.`,
          embeds: [embed],
          ephemeral: true
        });
      }

      // ── Modal submit — ticket buttons ───────────────────────────────
      if (id.startsWith('buttonadd_modal_')) {
        const messageId = id.replace('buttonadd_modal_', '');
        const guildId = interaction.guild.id;

        const message = await interaction.channel.messages.fetch(messageId).catch(() => null);
        if (!message) {
          return interaction.reply({ embeds: [errorEmbed('That message no longer exists in this channel.')], ephemeral: true });
        }

        const labels = [];
        for (let i = 1; i <= 5; i++) {
          const val = interaction.fields.getTextInputValue(`button${i}`).trim();
          if (val) labels.push(val);
        }
        if (!labels.length) {
          return interaction.reply({ embeds: [errorEmbed('You need to fill in at least Button 1.')], ephemeral: true });
        }

        const newButtons = labels.map((label) => {
          db.prepare('INSERT INTO ticket_buttons (guild_id, message_id, channel_id, label) VALUES (?, ?, ?, ?)')
            .run(guildId, messageId, interaction.channel.id, label);
          // Look the row back up by its natural key rather than relying on last_insert_rowid(),
          // which isn't reliable through this project's sql.js wrapper.
          const inserted = db
            .prepare('SELECT id FROM ticket_buttons WHERE guild_id = ? AND message_id = ? AND label = ? AND custom_id IS NULL ORDER BY id DESC LIMIT 1')
            .get(guildId, messageId, label);
          const customId = `ticket_btn_${inserted.id}`;
          db.prepare('UPDATE ticket_buttons SET custom_id = ? WHERE id = ?').run(customId, inserted.id);
          return new ButtonBuilder().setCustomId(customId).setLabel(label).setStyle(ButtonStyle.Primary).setEmoji('🎫');
        });

        // Preserve existing rows, then append new buttons in rows of up to 5.
        const existingRows = (message.components || []).map((row) =>
          new ActionRowBuilder().addComponents(row.components.map((c) => ButtonBuilder.from(c)))
        );
        const addedRows = [];
        for (let i = 0; i < newButtons.length; i += 5) {
          addedRows.push(new ActionRowBuilder().addComponents(newButtons.slice(i, i + 5)));
        }
        const allRows = [...existingRows, ...addedRows].slice(0, 5);

        await message.edit({ components: allRows });

        return interaction.reply({ embeds: [successEmbed(`Added ${labels.length} ticket button(s): ${labels.map((l) => `\`${l}\``).join(', ')}`)], ephemeral: true });
      }

      return; // unknown modal
    }

    // ── Giveaway enter button ────────────────────────────────────────
    if (interaction.isButton() && interaction.customId.startsWith('giveaway_enter_')) {
      const gwId = parseInt(interaction.customId.split('_')[2]);
      const gw = db.prepare('SELECT * FROM giveaways WHERE id = ?').get(gwId);
      if (!gw || gw.ended) return interaction.reply({ content: '❌ This giveaway has already ended.', ephemeral: true });

      const existing = db.prepare('SELECT 1 FROM giveaway_entries WHERE giveaway_id = ? AND user_id = ?').get(gwId, interaction.user.id);
      if (existing) return interaction.reply({ content: '✅ You are already entered!', ephemeral: true });

      db.prepare('INSERT INTO giveaway_entries (giveaway_id, user_id) VALUES (?, ?)').run(gwId, interaction.user.id);
      const count = db.prepare('SELECT COUNT(*) as c FROM giveaway_entries WHERE giveaway_id = ?').get(gwId).c;

      const msg = await interaction.message.fetch().catch(() => null);
      if (msg) {
        const updated = EmbedBuilder.from(msg.embeds[0]).setFooter({ text: `${count} entries` });
        await msg.edit({
          embeds: [updated],
          components: [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`giveaway_enter_${gwId}`).setLabel(`🎉 Enter Giveaway (${count})`).setStyle(ButtonStyle.Success)
          )]
        }).catch(() => {});
      }

      return interaction.reply({ content: `🎉 You entered the giveaway for **${gw.prize}**!`, ephemeral: true });
    }

    // ── Ticket: open button ──────────────────────────────────────────
    if (interaction.isButton() && interaction.customId.startsWith('ticket_btn_')) {
      const btnId = interaction.customId.replace('ticket_btn_', '');
      const btnRow = db.prepare('SELECT * FROM ticket_buttons WHERE id = ?').get(btnId);
      if (!btnRow) {
        return interaction.reply({ embeds: [errorEmbed('This button is no longer configured.')], ephemeral: true });
      }
      await interaction.deferReply({ ephemeral: true });
      return createTicket(interaction, btnRow.label);
    }

    // ── Ticket: close-request confirm / deny ─────────────────────────
    if (interaction.isButton() && interaction.customId.startsWith('ticket_closereq_')) {
      const isConfirm = interaction.customId.startsWith('ticket_closereq_confirm_');
      const ticketId = interaction.customId.replace('ticket_closereq_confirm_', '').replace('ticket_closereq_deny_', '');
      const ticket = db.prepare('SELECT * FROM tickets WHERE id = ?').get(ticketId);

      if (!ticket) {
        return interaction.reply({ embeds: [errorEmbed('This ticket no longer exists.')], ephemeral: true });
      }
      if (interaction.user.id !== ticket.owner_id) {
        return interaction.reply({ embeds: [errorEmbed('Only the ticket creator can respond to a close request.')], ephemeral: true });
      }

      // Disable the buttons on the original message (guard against an already-modified message)
      const oldRow = interaction.message.components?.[0];
      if (oldRow?.components?.length) {
        const disabledRow = new ActionRowBuilder().addComponents(
          oldRow.components.map((c) => ButtonBuilder.from(c).setDisabled(true))
        );
        await interaction.update({ components: [disabledRow] });
      } else {
        await interaction.deferUpdate();
      }

      if (isConfirm) {
        const reason = ticket.close_request_reason || 'No reason provided';
        return closeTicketChannel(interaction.channel, ticket, reason, interaction.user);
      }
      return interaction.followUp({ embeds: [successEmbed('Close request denied — this ticket stays open.')] });
    }

    // ── Slash commands ───────────────────────────────────────────────
    if (!interaction.isChatInputCommand()) return;
    const command = interaction.client.commands.get(interaction.commandName);
    if (!command) return;
    try {
      await command.execute(interaction);
    } catch (err) {
      console.error(`[ERROR] /${interaction.commandName}:`, err);
      const msg = { content: '⚠️ Something went wrong.', ephemeral: true };
      if (interaction.replied || interaction.deferred) await interaction.followUp(msg).catch(() => {});
      else await interaction.reply(msg).catch(() => {});
    }
   } catch (err) {
     console.error('[ERROR] interactionCreate:', err);
     const msg = { content: '⚠️ Something went wrong handling that.', ephemeral: true };
     if (interaction.replied || interaction.deferred) await interaction.followUp(msg).catch(() => {});
     else await interaction.reply(msg).catch(() => {});
   }
  },
};
