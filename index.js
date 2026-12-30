const fs = require('fs');
const path = require('path');

const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  EmbedBuilder,
  AttachmentBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const STAFF_ROLE_ID = process.env.STAFF_ROLE_ID || '';

const SUPPORT_ROLE_ID = '1578785303471198359';
const CENSORSHIP_ROLE_ID = '1576023829803696201';

const EMOJI_SUPPORT = '<:7rt:1587838470292766795>';
const EMOJI_CENSORSHIP = '<a:19:1577610127630929992>';
const EMOJI_PARTNERSHIP = '<:pp521:1584614042788700250>';
const EMOJI_CLAIM = '<:7rt_56:1584690043484770476>';

const LIGHT_BLUE = 0x65C7FF;

const BANNER_FILE = path.join(__dirname, 'banner.jpg');
const POINTS_FILE = path.join(__dirname, 'points.json');
const TICKETS_FILE = path.join(__dirname, 'tickets.json');

if (!TOKEN || !CLIENT_ID) {
  console.error('Missing DISCORD_TOKEN or CLIENT_ID in environment variables.');
  process.exit(1);
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds],
});

const ticketMeta = new Map();

function readJson(file, fallback = {}) {
  try {
    if (!fs.existsSync(file)) {
      fs.writeFileSync(file, JSON.stringify(fallback, null, 2), 'utf8');
      return fallback;
    }

    const raw = fs.readFileSync(file, 'utf8').trim();
    return raw ? JSON.parse(raw) : fallback;
  } catch (err) {
    console.error(`Could not read ${path.basename(file)}:`, err);
    return fallback;
  }
}

function writeJson(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

function loadPoints() {
  return readJson(POINTS_FILE, {});
}

function savePoints(data) {
  writeJson(POINTS_FILE, data);
}

function loadTickets() {
  return readJson(TICKETS_FILE, {});
}

function saveTickets(data) {
  writeJson(TICKETS_FILE, data);
}

function bannerFile() {
  return fs.existsSync(BANNER_FILE)
    ? new AttachmentBuilder(BANNER_FILE, { name: 'banner.jpg' })
    : null;
}

function bannerEmbed(title = null, description = null, color = LIGHT_BLUE) {
  const embed = new EmbedBuilder().setColor(color);

  if (title) embed.setTitle(title);
  if (description) embed.setDescription(description);

  if (fs.existsSync(BANNER_FILE)) {
    embed.setImage('attachment://banner.jpg');
  }

  return embed;
}

function isUpperStaff(member) {
  if (!member) return false;

  return (
    member.permissions.has(PermissionFlagsBits.Administrator) ||
    Boolean(STAFF_ROLE_ID && member.roles.cache.has(STAFF_ROLE_ID))
  );
}

function canClaimType(member, type) {
  if (!member) return false;

  if (type === 'partnership') {
    return isUpperStaff(member);
  }

  if (type === 'support') {
    return isUpperStaff(member) || member.roles.cache.has(SUPPORT_ROLE_ID);
  }

  if (type === 'censorship') {
    return isUpperStaff(member) || member.roles.cache.has(CENSORSHIP_ROLE_ID);
  }

  return false;
}

function canManageTicket(member, meta) {
  if (!member || !meta) return false;
  return (
    member.id === meta.openerId ||
    member.id === meta.claimedBy ||
    isUpperStaff(member) ||
    canClaimType(member, meta.type)
  );
}

function getStaffRolesForType(type) {
  const roles = [];
  if (STAFF_ROLE_ID) roles.push(STAFF_ROLE_ID);
  if (type === 'support' && SUPPORT_ROLE_ID) roles.push(SUPPORT_ROLE_ID);
  if (type === 'censorship' && CENSORSHIP_ROLE_ID) roles.push(CENSORSHIP_ROLE_ID);
  return [...new Set(roles)];
}

async function getOrCreateCategory(guild, name, type) {
  let category = guild.channels.cache.find(
    ch => ch.type === ChannelType.GuildCategory && ch.name === name
  );

  if (category) return category;

  const overwrites = [
    {
      id: guild.roles.everyone.id,
      deny: [PermissionFlagsBits.ViewChannel],
    },
    {
      id: client.user.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.ManageChannels,
      ],
    },
  ];

  for (const roleId of getStaffRolesForType(type)) {
    overwrites.push({
      id: roleId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
      ],
    });
  }

  return guild.channels.create({
    name,
    type: ChannelType.GuildCategory,
    permissionOverwrites: overwrites,
  });
}

function ticketTypeMenu() {
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId('ticket_type_menu')
      .setPlaceholder('اختر خيار التذكرة')
      .addOptions(
        new StringSelectMenuOptionBuilder()
          .setLabel('الدعم الفني')
          .setDescription('افتح تذكرة للدعم الفني')
          .setValue('support')
          .setEmoji(EMOJI_SUPPORT),

        new StringSelectMenuOptionBuilder()
          .setLabel('طلب رقابي')
          .setDescription('افتح تذكرة للرقابة')
          .setValue('censorship')
          .setEmoji(EMOJI_CENSORSHIP),

        new StringSelectMenuOptionBuilder()
          .setLabel('طلب شراكة أو إعلان')
          .setDescription('طلبات الشراكة والإعلانات')
          .setValue('partnership')
          .setEmoji(EMOJI_PARTNERSHIP)
      )
  );
}

function ticketButtons() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('claim_ticket')
      .setLabel('استلام')
      .setEmoji(EMOJI_CLAIM)
      .setStyle(ButtonStyle.Success),

    new ButtonBuilder()
      .setCustomId('close_ticket_btn')
      .setLabel('إغلاق التذكرة')
      .setEmoji('🔒')
      .setStyle(ButtonStyle.Danger)
  );
}

function makeTicketName(prefix, username) {
  const safe = username
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '')
    .slice(0, 70);

  return `${prefix}-${safe || 'member'}`.slice(0, 90);
}

async function openTicket(interaction, type) {
  const guild = interaction.guild;
  const opener = interaction.user;

  const types = {
    support: {
      category: 'Support Ticket 📋',
      prefix: 'support',
      role: SUPPORT_ROLE_ID,
      title: 'تذكرة الدعم الفني',
      mention: `<@&${SUPPORT_ROLE_ID}>`,
    },
    censorship: {
      category: 'Censorship Ticket',
      prefix: 'censorship',
      role: CENSORSHIP_ROLE_ID,
      title: 'تذكرة طلب رقابي',
      mention: `<@&${CENSORSHIP_ROLE_ID}>`,
    },
    partnership: {
      category: 'طلب شراكة أو إعلانات',
      prefix: 'partner',
      role: '',
      title: 'تذكرة طلب شراكة أو إعلان',
      mention: '@here',
    },
  };

  const config = types[type];
  if (!config) {
    return interaction.reply({
      content: 'نوع التذكرة غير معروف.',
      ephemeral: true,
    });
  }

  const allTickets = loadTickets();
  const alreadyOpen = Object.values(allTickets).find(
    t => t.guildId === guild.id && t.openerId === opener.id && t.type === type
  );

  if (alreadyOpen && guild.channels.cache.has(alreadyOpen.channelId)) {
    return interaction.reply({
      content: `لديك تذكرة مفتوحة من هذا النوع بالفعل: <#${alreadyOpen.channelId}>`,
      ephemeral: true,
    });
  }

  const category = await getOrCreateCategory(guild, config.category, type);

  const overwrites = [
    {
      id: guild.roles.everyone.id,
      deny: [PermissionFlagsBits.ViewChannel],
    },
    {
      id: opener.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
      ],
    },
    {
      id: client.user.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.ManageChannels,
      ],
    },
  ];

  for (const roleId of getStaffRolesForType(type)) {
    overwrites.push({
      id: roleId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
      ],
    });
  }

  const channel = await guild.channels.create({
    name: makeTicketName(config.prefix, opener.username),
    type: ChannelType.GuildText,
    parent: category.id,
    permissionOverwrites: overwrites,
  });

  const meta = {
    guildId: guild.id,
    channelId: channel.id,
    openerId: opener.id,
    type,
    claimedBy: null,
    openedAt: Date.now(),
  };

  ticketMeta.set(channel.id, meta);
  allTickets[channel.id] = meta;
  saveTickets(allTickets);

  const files = bannerFile();

  await channel.send({
    content: `${opener} ${config.mention}`,
    embeds: [
      bannerEmbed(
        config.title,
        `تم فتح التذكرة بواسطة ${opener}.\nاضغط **استلام** إذا كنت من الإدارة المختصة، أو **إغلاق التذكرة** لإنهاء الطلب.`
      ),
    ],
    components: [ticketButtons()],
    files: files ? [files] : [],
    allowedMentions: {
      users: [opener.id],
      roles: config.role ? [config.role] : [],
      parse: type === 'partnership' ? ['here'] : [],
    },
  });

  await interaction.reply({
    content: `تم فتح تذكرتك بنجاح: ${channel}`,
    ephemeral: true,
  });
}

async function closeTicket(channel, meta, reason, closedBy) {
  const embed = new EmbedBuilder()
    .setColor(LIGHT_BLUE)
    .setTitle('تم إغلاق التذكرة')
    .addFields(
      { name: 'صاحب التذكرة', value: `<@${meta.openerId}>`, inline: true },
      { name: 'بواسطة', value: `${closedBy}`, inline: true },
      { name: 'السبب', value: reason || 'لم يتم تحديد سبب', inline: false }
    )
    .setTimestamp();

  await channel.send({ embeds: [embed] }).catch(() => {});

  const allTickets = loadTickets();
  delete allTickets[channel.id];
  saveTickets(allTickets);
  ticketMeta.delete(channel.id);

  setTimeout(() => {
    channel.delete('Ticket closed').catch(() => {});
  }, 4000);
}

client.once('clientReady', async () => {
  console.log(`Logged in as ${client.user.tag}`);

  const saved = loadTickets();
  for (const [channelId, meta] of Object.entries(saved)) {
    ticketMeta.set(channelId, meta);
  }

  const commands = [
    new SlashCommandBuilder()
      .setName('stup')
      .setDescription('إرسال لوحة التذاكر الرئيسية')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    new SlashCommandBuilder()
      .setName('points')
      .setDescription('عرض نقاط إداري')
      .addUserOption(opt =>
        opt
          .setName('user')
          .setDescription('الإداري (اختياري)')
          .setRequired(false)
      ),
  ].map(cmd => cmd.toJSON());

  try {
    const rest = new REST({ version: '10' }).setToken(TOKEN);
    await rest.put(Routes.applicationCommands(CLIENT_ID), { body: commands });
    console.log('Slash commands registered.');
  } catch (err) {
    console.error('Command registration failed:', err);
  }
});

client.on('interactionCreate', async interaction => {
  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === 'stup') {
        const files = bannerFile();

        return interaction.reply({
          embeds: [bannerEmbed(null, null, LIGHT_BLUE)],
          components: [ticketTypeMenu()],
          files: files ? [files] : [],
        });
      }

      if (interaction.commandName === 'points') {
        const target = interaction.options.getUser('user') || interaction.user;
        const points = loadPoints();

        return interaction.reply({
          content: `نقاط ${target}: **${points[target.id] || 0}**`,
          ephemeral: true,
        });
      }
    }

    if (interaction.isStringSelectMenu()) {
      if (interaction.customId === 'ticket_type_menu') {
        return openTicket(interaction, interaction.values[0]);
      }
    }

    if (interaction.isButton()) {
      if (interaction.customId === 'claim_ticket') {
        const meta = ticketMeta.get(interaction.channelId) || loadTickets()[interaction.channelId];

        if (!meta) {
          return interaction.reply({
            content: 'تعذر التحقق من بيانات التذكرة.',
            ephemeral: true,
          });
        }

        if (!canClaimType(interaction.member, meta.type)) {
          return interaction.reply({
            content: 'هذا الزر مخصص للإدارة المختصة فقط.',
            ephemeral: true,
          });
        }

        if (interaction.user.id === meta.openerId) {
          return interaction.reply({
            content: 'لا يمكنك استلام تذكرة قمت بفتحها بنفسك.',
            ephemeral: true,
          });
        }

        if (meta.claimedBy) {
          return interaction.reply({
            content: `تم استلام التذكرة مسبقاً بواسطة <@${meta.claimedBy}>.`,
            ephemeral: true,
          });
        }

        meta.claimedBy = interaction.user.id;
        ticketMeta.set(interaction.channelId, meta);

        const allTickets = loadTickets();
        allTickets[interaction.channelId] = meta;
        saveTickets(allTickets);

        // منع بقية الإدارة من الكتابة والسماح للمستلم وصاحب التذكرة فقط
        for (const roleId of getStaffRolesForType(meta.type)) {
          await interaction.channel.permissionOverwrites.edit(roleId, {
            SendMessages: false,
          }).catch(() => {});
        }

        await interaction.channel.permissionOverwrites.edit(interaction.user.id, {
          ViewChannel: true,
          SendMessages: true,
          ReadMessageHistory: true,
          AttachFiles: true,
        }).catch(() => {});

        await interaction.channel.permissionOverwrites.edit(meta.openerId, {
          ViewChannel: true,
          SendMessages: true,
          ReadMessageHistory: true,
          AttachFiles: true,
        }).catch(() => {});

        const points = loadPoints();
        points[interaction.user.id] = (points[interaction.user.id] || 0) + 1;
        savePoints(points);

        return interaction.reply({
          content:
            `تم استلام التذكرة بواسطة ${interaction.user} وتم منشن <@${meta.openerId}>.\n` +
            `الكتابة الآن متاحة لصاحب التذكرة والإداري المستلم فقط.`,
          allowedMentions: {
            users: [interaction.user.id, meta.openerId],
          },
        });
      }

      if (interaction.customId === 'close_ticket_btn') {
        const meta = ticketMeta.get(interaction.channelId) || loadTickets()[interaction.channelId];

        if (!meta) {
          return interaction.reply({
            content: 'هذه القناة ليست تذكرة مسجلة.',
            ephemeral: true,
          });
        }

        if (!canManageTicket(interaction.member, meta)) {
          return interaction.reply({
            content: 'ليس لديك صلاحية إغلاق هذه التذكرة.',
            ephemeral: true,
          });
        }

        const modal = new ModalBuilder()
          .setCustomId('close_ticket_modal')
          .setTitle('إغلاق التذكرة');

        const input = new TextInputBuilder()
          .setCustomId('close_reason')
          .setLabel('سبب الإغلاق (اختياري)')
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(false)
          .setMaxLength(500);

        modal.addComponents(new ActionRowBuilder().addComponents(input));
        return interaction.showModal(modal);
      }
    }

    if (interaction.isModalSubmit()) {
      if (interaction.customId === 'close_ticket_modal') {
        const meta = ticketMeta.get(interaction.channelId) || loadTickets()[interaction.channelId];

        if (!meta || !canManageTicket(interaction.member, meta)) {
          return interaction.reply({
            content: 'لا تملك صلاحية إغلاق هذه التذكرة.',
            ephemeral: true,
          });
        }

        const reason = interaction.fields.getTextInputValue('close_reason') || 'لم يتم تحديد سبب';

        await interaction.reply({
          content: 'سيتم إغلاق التذكرة خلال 4 ثوانٍ...',
          ephemeral: true,
        });

        await closeTicket(interaction.channel, meta, reason, interaction.user);
      }
    }
  } catch (err) {
    console.error('Interaction error:', err);

    const message = err.message || 'حدث خطأ أثناء تنفيذ الطلب.';
    if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
      await interaction.reply({ content: message, ephemeral: true }).catch(() => {});
    }
  }
});

client.login(TOKEN);
