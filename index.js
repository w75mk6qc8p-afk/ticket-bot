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
  MessageFlags,
} = require('discord.js');

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID || '';
const STAFF_ROLE_ID = process.env.STAFF_ROLE_ID || '';
const HIGH_MANAGEMENT_ROLE_ID = process.env.HIGH_MANAGEMENT_ROLE_ID || '';
const HIGH_MANAGEMENT_ROLE_NAME = '𝟳𝗥𝗧 | 𝗛𝗶𝗴𝗵 𝗠𝗮𝗻𝗮𝗴𝗲𝗺𝗲𝗻𝘁';
const BANNER_URL =
  process.env.BANNER_URL ||
  'https://cdn.imagetourls.com/uploads/tyImg/16zExOsVE.jpg';

const SUPPORT_ROLE_ID = '1578785303471198359';
const CENSORSHIP_ROLE_ID = '1576023829803696201';

const EMOJI_SUPPORT = '<:7rt:1587838470292766795>';
const EMOJI_CENSORSHIP = '<a:19:1577610127630929992>';
const EMOJI_PARTNERSHIP = '<:pp521:1584614042788700250>';
const EMOJI_CLAIM = '<:7rt_56:1584690043484770476>';

const LIGHT_BLUE = 0x65C7FF;

const BANNER_FILES = [
  'banner.jpg',
  'banner.jpeg',
  'banner.png',
  'banner.webp',
].map(name => path.join(__dirname, name));

const POINTS_FILE = path.join(__dirname, 'points.json');
const TICKETS_FILE = path.join(__dirname, 'tickets.json');
const LOGS_FILE = path.join(__dirname, 'logs.json');
const PANEL_FILE = path.join(__dirname, 'panel.json');

if (!TOKEN || !CLIENT_ID) {
  console.error('Missing DISCORD_TOKEN or CLIENT_ID in environment variables.');
  process.exit(1);
}

process.on('unhandledRejection', err => {
  console.error('Unhandled Rejection:', err);
});

process.on('uncaughtException', err => {
  console.error('Uncaught Exception:', err);
});

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
});

const ticketMeta = new Map();
const openingLocks = new Set();
let commandsRegistered = false;

const TICKET_TYPES = {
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

function parseEmoji(emojiStr) {
  const match = emojiStr.match(/^<(a?):(\w+):(\d+)>$/);
  if (!match) return emojiStr;
  return { animated: Boolean(match[1]), name: match[2], id: match[3] };
}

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

function loadLogsConfig() {
  const raw = readJson(LOGS_FILE, {});
  return {
    system: raw.system || null,
    tickets: raw.tickets || null,
    points: raw.points || null,
  };
}

function saveLogsConfig(cfg) {
  writeJson(LOGS_FILE, {
    system: cfg.system || null,
    tickets: cfg.tickets || null,
    points: cfg.points || null,
  });
}

function loadPanels() {
  const raw = readJson(PANEL_FILE, {});
  return raw && typeof raw === 'object' ? raw : {};
}

function savePanels(data) {
  writeJson(PANEL_FILE, data);
}

async function sendLog(guild, type, embed) {
  if (!guild) return;
  const cfg = loadLogsConfig();
  const channelId = cfg[type];
  if (!channelId) return;

  const channel =
    guild.channels.cache.get(channelId) ||
    (await guild.channels.fetch(channelId).catch(() => null));

  if (!channel || !channel.isTextBased()) return;
  await channel.send({ embeds: [embed] }).catch(() => {});
}

function normalizeTicketsStore(raw) {
  if (raw && typeof raw === 'object' && raw.tickets && typeof raw.tickets === 'object') {
    return {
      lastNumber: Number(raw.lastNumber) || 0,
      tickets: raw.tickets,
    };
  }
  return {
    lastNumber: 0,
    tickets: raw && typeof raw === 'object' ? raw : {},
  };
}

function loadTicketsStore() {
  return normalizeTicketsStore(readJson(TICKETS_FILE, { lastNumber: 0, tickets: {} }));
}

function saveTicketsStore(store) {
  writeJson(TICKETS_FILE, {
    lastNumber: Number(store.lastNumber) || 0,
    tickets: store.tickets || {},
  });
}

function getNextTicketNumber(store) {
  let maxExisting = Number(store.lastNumber) || 0;
  for (const meta of Object.values(store.tickets || {})) {
    const num = Number(meta?.ticketNumber) || 0;
    if (num > maxExisting) maxExisting = num;
  }
  const next = maxExisting + 1;
  store.lastNumber = next;
  return next;
}

function formatTicketNumber(num) {
  return String(num).padStart(4, '0');
}

function findBannerPath() {
  return BANNER_FILES.find(file => fs.existsSync(file)) || null;
}

function bannerFile() {
  const filePath = findBannerPath();
  if (!filePath) return null;
  return new AttachmentBuilder(filePath, { name: path.basename(filePath) });
}

function bannerEmbed(title = null, description = null, color = LIGHT_BLUE, attachmentName = null) {
  const embed = new EmbedBuilder().setColor(color);
  if (title) embed.setTitle(title);
  if (description) embed.setDescription(description);

  if (attachmentName) {
    embed.setImage(`attachment://${attachmentName}`);
  } else if (BANNER_URL) {
    embed.setImage(BANNER_URL);
  }
  return embed;
}

function hasHighManagementRole(member) {
  if (!member) return false;
  if (HIGH_MANAGEMENT_ROLE_ID && member.roles.cache.has(HIGH_MANAGEMENT_ROLE_ID)) {
    return true;
  }
  return member.roles.cache.some(role => role.name === HIGH_MANAGEMENT_ROLE_NAME);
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
  if (type === 'partnership') return isUpperStaff(member);
  if (type === 'support') return isUpperStaff(member) || member.roles.cache.has(SUPPORT_ROLE_ID);
  if (type === 'censorship') return isUpperStaff(member) || member.roles.cache.has(CENSORSHIP_ROLE_ID);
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

function getTicketMeta(channelId) {
  if (ticketMeta.has(channelId)) return ticketMeta.get(channelId);
  const store = loadTicketsStore();
  return store.tickets[channelId] || null;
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

function ticketTypeMenu(nonce = '') {
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(nonce ? `ticket_type_menu:${nonce}` : 'ticket_type_menu')
      .setPlaceholder('اختر خيار التذكرة')
      .addOptions(
        new StringSelectMenuOptionBuilder()
          .setLabel('الدعم الفني')
          .setValue('support')
          .setEmoji(parseEmoji(EMOJI_SUPPORT)),
        new StringSelectMenuOptionBuilder()
          .setLabel('طلب رقابي')
          .setValue('censorship')
          .setEmoji(parseEmoji(EMOJI_CENSORSHIP)),
        new StringSelectMenuOptionBuilder()
          .setLabel('طلب شراكة أو إعلان')
          .setValue('partnership')
          .setEmoji(parseEmoji(EMOJI_PARTNERSHIP)),
        new StringSelectMenuOptionBuilder()
          .setLabel('ريست القائمة')
          .setValue('reset_menu')
          .setEmoji('🔄')
      )
  );
}

function ticketButtons() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('claim_ticket')
      .setLabel('استلام')
      .setEmoji(parseEmoji(EMOJI_CLAIM))
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('reset_ticket_btn')
      .setLabel('ريست')
      .setEmoji('🔄')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('close_ticket_btn')
      .setLabel('إغلاق التذكرة')
      .setEmoji('🔒')
      .setStyle(ButtonStyle.Danger)
  );
}

function makeTicketName(prefix, ticketNumber) {
  return `${prefix}-${formatTicketNumber(ticketNumber)}`.slice(0, 90);
}

async function syncSavedPanels() {
  const panels = loadPanels();
  let changed = false;

  for (const [guildId, info] of Object.entries(panels)) {
    if (!info?.channelId || !info?.messageId) continue;
    const guild = client.guilds.cache.get(guildId) || (await client.guilds.fetch(guildId).catch(() => null));
    if (!guild) continue;

    const channel =
      guild.channels.cache.get(info.channelId) ||
      (await guild.channels.fetch(info.channelId).catch(() => null));
    if (!channel || !channel.isTextBased()) continue;

    const message = await channel.messages.fetch(info.messageId).catch(() => null);
    if (!message) {
      delete panels[guildId];
      changed = true;
      continue;
    }

    const file = bannerFile();
    const nonce = Date.now().toString(36);
    const embed = bannerEmbed('\u200b', null, LIGHT_BLUE, file ? file.name : null);

    await message
      .edit({
        embeds: [embed],
        components: [ticketTypeMenu(nonce)],
        files: file ? [file] : [],
      })
      .catch(() => {});
  }

  if (changed) savePanels(panels);
}

async function registerSlashCommands() {
  if (commandsRegistered) return;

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
    new SlashCommandBuilder()
      .setName('manage-points')
      .setDescription('إضافة أو خصم نقاط إداري (High Management فقط)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addSubcommand(sub =>
        sub
          .setName('add')
          .setDescription('إضافة نقاط لإداري')
          .addUserOption(opt =>
            opt.setName('user').setDescription('الإداري').setRequired(true)
          )
          .addIntegerOption(opt =>
            opt
              .setName('amount')
              .setDescription('عدد النقاط')
              .setMinValue(1)
              .setRequired(true)
          )
      )
      .addSubcommand(sub =>
        sub
          .setName('remove')
          .setDescription('خصم نقاط من إداري')
          .addUserOption(opt =>
            opt.setName('user').setDescription('الإداري').setRequired(true)
          )
          .addIntegerOption(opt =>
            opt
              .setName('amount')
              .setDescription('عدد النقاط')
              .setMinValue(1)
              .setRequired(true)
          )
      ),
    new SlashCommandBuilder()
      .setName('set-system-log')
      .setDescription('تحديد روم لوق النظام')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addChannelOption(opt =>
        opt
          .setName('channel')
          .setDescription('الروم النصي للوق النظام')
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName('set-ticket-log')
      .setDescription('تحديد روم لوق التذاكر')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addChannelOption(opt =>
        opt
          .setName('channel')
          .setDescription('الروم النصي للوق التذاكر')
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName('set-points-log')
      .setDescription('تحديد روم لوق النقاط')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addChannelOption(opt =>
        opt
          .setName('channel')
          .setDescription('الروم النصي للوق النقاط')
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(true)
      ),
  ].map(cmd => cmd.toJSON());

  const rest = new REST({ version: '10' }).setToken(TOKEN);

  if (GUILD_ID) {
    await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: commands });
    console.log(`Guild slash commands registered for ${GUILD_ID}.`);
  } else {
    await rest.put(Routes.applicationCommands(CLIENT_ID), { body: commands });
    console.log('Global slash commands registered.');
  }

  commandsRegistered = true;
}

async function openTicket(interaction, type) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const guild = interaction.guild;
  const opener = interaction.user;
  const lockKey = `${guild.id}:${opener.id}:${type}`;

  if (openingLocks.has(lockKey)) {
    return interaction.editReply('جاري فتح التذكرة بالفعل، انتظر لحظة...');
  }
  openingLocks.add(lockKey);

  try {
    const config = TICKET_TYPES[type];
    if (!config) {
      return interaction.editReply('نوع التذكرة غير معروف.');
    }

    const store = loadTicketsStore();
    const alreadyOpen = Object.values(store.tickets).find(
      t => t.guildId === guild.id && t.openerId === opener.id && t.type === type
    );

    if (alreadyOpen && guild.channels.cache.has(alreadyOpen.channelId)) {
      return interaction.editReply(
        `لديك تذكرة مفتوحة من هذا النوع بالفعل: <#${alreadyOpen.channelId}>`
      );
    }

    const ticketNumber = getNextTicketNumber(store);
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
      name: makeTicketName(config.prefix, ticketNumber),
      type: ChannelType.GuildText,
      parent: category.id,
      permissionOverwrites: overwrites,
    });

    const meta = {
      guildId: guild.id,
      channelId: channel.id,
      ticketNumber,
      openerId: opener.id,
      type,
      claimedBy: null,
      openedAt: Date.now(),
    };

    ticketMeta.set(channel.id, meta);
    store.tickets[channel.id] = meta;
    saveTicketsStore(store);

    const file = bannerFile();
    const formattedNumber = formatTicketNumber(ticketNumber);
    const embed = bannerEmbed(
      `${config.title} #${formattedNumber}`,
      `رقم التذكرة: **${formattedNumber}**\n` +
        `تم فتح التذكرة بواسطة ${opener}.\n` +
        `اضغط **استلام** إذا كنت من الإدارة المختصة، **ريست** لإعادة تهيئة الأزرار، أو **إغلاق التذكرة** لإنهاء الطلب.`,
      LIGHT_BLUE,
      file ? file.name : null
    );

    const payload = {
      content: `${opener} ${config.mention}`.trim(),
      embeds: [embed],
      components: [ticketButtons()],
      files: file ? [file] : [],
      allowedMentions: {
        users: [opener.id],
        roles: config.role ? [config.role] : [],
        parse: type === 'partnership' ? ['everyone'] : [],
      },
    };

    try {
      await channel.send(payload);
    } catch (err) {
      if (type === 'partnership') {
        await channel.send({
          ...payload,
          content: `${opener}`,
          allowedMentions: { users: [opener.id], roles: [], parse: [] },
        });
      } else {
        throw err;
      }
    }

    await sendLog(
      guild,
      'tickets',
      new EmbedBuilder()
        .setColor(LIGHT_BLUE)
        .setTitle(`فتح تذكرة #${formattedNumber}`)
        .addFields(
          { name: 'النوع', value: config.title, inline: true },
          { name: 'صاحب التذكرة', value: `${opener}`, inline: true },
          { name: 'الروم', value: `${channel}`, inline: true }
        )
        .setTimestamp()
    );

    await interaction.editReply(`تم فتح تذكرتك رقم **${formattedNumber}** بنجاح: ${channel}`);
  } finally {
    openingLocks.delete(lockKey);
  }
}

async function resetTicket(interaction, meta) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const channel = interaction.channel;
  const config = TICKET_TYPES[meta.type] || {
    role: '',
    title: 'تذكرة',
    mention: '',
  };

  for (const roleId of getStaffRolesForType(meta.type)) {
    await channel.permissionOverwrites.edit(roleId, {
      ViewChannel: true,
      SendMessages: true,
      ReadMessageHistory: true,
    }).catch(() => {});
  }

  await channel.permissionOverwrites.edit(meta.openerId, {
    ViewChannel: true,
    SendMessages: true,
    ReadMessageHistory: true,
    AttachFiles: true,
  }).catch(() => {});

  const previousClaimer = meta.claimedBy;
  meta.claimedBy = null;
  ticketMeta.set(channel.id, meta);

  const store = loadTicketsStore();
  store.tickets[channel.id] = meta;
  saveTicketsStore(store);

  const file = bannerFile();
  const formattedNumber = meta.ticketNumber ? formatTicketNumber(meta.ticketNumber) : 'غير معروف';
  const embed = bannerEmbed(
    `${config.title} #${formattedNumber}`,
    `تم عمل **ريست** للتذكرة بواسطة ${interaction.user}.\n` +
      `تمت إعادة فتح الكتابة للإدارة المختصة وإعادة تفعيل الأزرار.`,
    LIGHT_BLUE,
    file ? file.name : null
  );

  await channel.send({
    content: `<@${meta.openerId}> ${config.mention}`.trim(),
    embeds: [embed],
    components: [ticketButtons()],
    files: file ? [file] : [],
    allowedMentions: {
      users: [meta.openerId],
      roles: config.role ? [config.role] : [],
      parse: meta.type === 'partnership' ? ['everyone'] : [],
    },
  });

  await sendLog(
    interaction.guild,
    'tickets',
    new EmbedBuilder()
      .setColor(LIGHT_BLUE)
      .setTitle(`ريست تذكرة #${formattedNumber}`)
      .addFields(
        { name: 'القناة', value: `${channel}`, inline: true },
        { name: 'بواسطة', value: `${interaction.user}`, inline: true },
        {
          name: 'المستلم السابق',
          value: previousClaimer ? `<@${previousClaimer}>` : 'لم يتم الاستلام',
          inline: true,
        }
      )
      .setTimestamp()
  );

  await interaction.editReply('تم عمل ريست للتذكرة وإعادة تفعيل الأزرار بنجاح.');
}

async function closeTicket(channel, meta, closedBy) {
  const formattedNumber = meta.ticketNumber ? formatTicketNumber(meta.ticketNumber) : 'غير معروف';
  const embed = new EmbedBuilder()
    .setColor(LIGHT_BLUE)
    .setTitle(`تم إغلاق التذكرة #${formattedNumber}`)
    .addFields(
      { name: 'رقم التذكرة', value: `${formattedNumber}`, inline: true },
      { name: 'صاحب التذكرة', value: `<@${meta.openerId}>`, inline: true },
      { name: 'بواسطة', value: `${closedBy}`, inline: true }
    )
    .setTimestamp();

  await channel.send({ embeds: [embed] }).catch(() => {});

  await sendLog(
    channel.guild,
    'tickets',
    new EmbedBuilder()
      .setColor(LIGHT_BLUE)
      .setTitle(`إغلاق تذكرة #${formattedNumber}`)
      .addFields(
        { name: 'القناة', value: `#${channel.name}`, inline: true },
        { name: 'صاحب التذكرة', value: `<@${meta.openerId}>`, inline: true },
        { name: 'أُغلقت بواسطة', value: `${closedBy}`, inline: true }
      )
      .setTimestamp()
  );

  const store = loadTicketsStore();
  delete store.tickets[channel.id];
  saveTicketsStore(store);
  ticketMeta.delete(channel.id);

  setTimeout(() => {
    channel.delete('Ticket closed').catch(() => {});
  }, 4000);
}

client.once('clientReady', async () => {
  console.log(`Logged in as ${client.user.tag}`);

  const store = loadTicketsStore();
  saveTicketsStore(store);
  for (const [channelId, meta] of Object.entries(store.tickets)) {
    ticketMeta.set(channelId, meta);
  }

  try {
    await registerSlashCommands();
  } catch (err) {
    console.error('Command registration failed:', err);
  }

  await syncSavedPanels().catch(err => {
    console.error('Panel sync failed:', err);
  });
});

client.on('interactionCreate', async interaction => {
  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === 'stup') {
        await interaction.deferReply();
        const file = bannerFile();
        const embed = bannerEmbed('\u200b', null, LIGHT_BLUE, file ? file.name : null);

        const sent = await interaction.editReply({
          embeds: [embed],
          components: [ticketTypeMenu()],
          files: file ? [file] : [],
        });

        if (interaction.guildId && sent?.id) {
          const panels = loadPanels();
          panels[interaction.guildId] = {
            channelId: interaction.channelId,
            messageId: sent.id,
          };
          savePanels(panels);
        }

        await sendLog(
          interaction.guild,
          'system',
          new EmbedBuilder()
            .setColor(LIGHT_BLUE)
            .setTitle('إرسال لوحة التذاكر')
            .addFields(
              { name: 'بواسطة', value: `${interaction.user}`, inline: true },
              { name: 'الروم', value: `${interaction.channel}`, inline: true }
            )
            .setTimestamp()
        );

        return;
      }

      if (interaction.commandName === 'points') {
        const target = interaction.options.getUser('user') || interaction.user;
        const points = loadPoints();

        return interaction.reply({
          content: `نقاط ${target}: **${points[target.id] || 0}**`,
          flags: MessageFlags.Ephemeral,
        });
      }

      if (interaction.commandName === 'manage-points') {
        const member =
          interaction.member ||
          (await interaction.guild?.members.fetch(interaction.user.id).catch(() => null));

        if (!hasHighManagementRole(member)) {
          return interaction.reply({
            content: `هذا الأمر مخصص لرتبة **${HIGH_MANAGEMENT_ROLE_NAME}** فقط.`,
            flags: MessageFlags.Ephemeral,
          });
        }

        const sub = interaction.options.getSubcommand();
        const target = interaction.options.getUser('user', true);
        const amount = interaction.options.getInteger('amount', true);

        const points = loadPoints();
        const current = Number(points[target.id]) || 0;
        const next = sub === 'add' ? current + amount : Math.max(0, current - amount);

        points[target.id] = next;
        savePoints(points);

        const actionLabel = sub === 'add' ? 'إضافة' : 'خصم';

        await sendLog(
          interaction.guild,
          'points',
          new EmbedBuilder()
            .setColor(LIGHT_BLUE)
            .setTitle(`${actionLabel} نقاط إداري`)
            .addFields(
              { name: 'الإداري', value: `${target}`, inline: true },
              { name: 'الكمية', value: `${amount}`, inline: true },
              { name: 'الرصيد الحالي', value: `${next}`, inline: true },
              { name: 'بواسطة', value: `${interaction.user}`, inline: false }
            )
            .setTimestamp()
        );

        return interaction.reply({
          content: `تم ${actionLabel} **${amount}** نقطة ${sub === 'add' ? 'لـ' : 'من'} ${target}. الرصيد الحالي: **${next}**`,
          flags: MessageFlags.Ephemeral,
        });
      }

      if (
        interaction.commandName === 'set-system-log' ||
        interaction.commandName === 'set-ticket-log' ||
        interaction.commandName === 'set-points-log'
      ) {
        const channel = interaction.options.getChannel('channel', true);
        const cfg = loadLogsConfig();

        const map = {
          'set-system-log': { key: 'system', label: 'لوق النظام' },
          'set-ticket-log': { key: 'tickets', label: 'لوق التذاكر' },
          'set-points-log': { key: 'points', label: 'لوق النقاط' },
        };

        const info = map[interaction.commandName];
        cfg[info.key] = channel.id;
        saveLogsConfig(cfg);

        await sendLog(
          interaction.guild,
          'system',
          new EmbedBuilder()
            .setColor(LIGHT_BLUE)
            .setTitle('تحديث إعدادات اللوق')
            .addFields(
              { name: 'النوع', value: info.label, inline: true },
              { name: 'الروم الجديد', value: `${channel}`, inline: true },
              { name: 'بواسطة', value: `${interaction.user}`, inline: true }
            )
            .setTimestamp()
        );

        return interaction.reply({
          content: `تم تحديد ${channel} كـ **${info.label}**.`,
          flags: MessageFlags.Ephemeral,
        });
      }
    }

    if (interaction.isStringSelectMenu()) {
      if (interaction.customId === 'ticket_type_menu' || interaction.customId.startsWith('ticket_type_menu:')) {
        const selected = interaction.values[0];
        const nonce = Date.now().toString(36);

        if (selected === 'reset_menu') {
          await interaction.update({
            components: [ticketTypeMenu(nonce)],
          });
          return;
        }

        await interaction.message
          .edit({ components: [ticketTypeMenu(nonce)] })
          .catch(() => {});

        return openTicket(interaction, selected);
      }
    }

    if (interaction.isButton()) {
      if (interaction.customId === 'claim_ticket') {
        const meta = getTicketMeta(interaction.channelId);

        if (!meta) {
          return interaction.reply({
            content: 'تعذر التحقق من بيانات التذكرة.',
            flags: MessageFlags.Ephemeral,
          });
        }

        if (!canClaimType(interaction.member, meta.type)) {
          return interaction.reply({
            content: 'هذا الزر مخصص للإدارة المختصة فقط.',
            flags: MessageFlags.Ephemeral,
          });
        }

        if (interaction.user.id === meta.openerId) {
          return interaction.reply({
            content: 'لا يمكنك استلام تذكرة قمت بفتحها بنفسك.',
            flags: MessageFlags.Ephemeral,
          });
        }

        if (meta.claimedBy) {
          return interaction.reply({
            content: `تم استلام التذكرة مسبقاً بواسطة <@${meta.claimedBy}>.`,
            flags: MessageFlags.Ephemeral,
          });
        }

        meta.claimedBy = interaction.user.id;
        ticketMeta.set(interaction.channelId, meta);

        const store = loadTicketsStore();
        store.tickets[interaction.channelId] = meta;
        saveTicketsStore(store);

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

        const formattedNumber = meta.ticketNumber ? formatTicketNumber(meta.ticketNumber) : 'غير معروف';

        await sendLog(
          interaction.guild,
          'tickets',
          new EmbedBuilder()
            .setColor(LIGHT_BLUE)
            .setTitle(`استلام تذكرة #${formattedNumber}`)
            .addFields(
              { name: 'القناة', value: `${interaction.channel}`, inline: true },
              { name: 'المستلم', value: `${interaction.user}`, inline: true },
              { name: 'صاحب التذكرة', value: `<@${meta.openerId}>`, inline: true }
            )
            .setTimestamp()
        );

        await sendLog(
          interaction.guild,
          'points',
          new EmbedBuilder()
            .setColor(LIGHT_BLUE)
            .setTitle('إضافة نقطة تلقائية (استلام تذكرة)')
            .addFields(
              { name: 'الإداري', value: `${interaction.user}`, inline: true },
              { name: 'الكمية', value: '1', inline: true },
              { name: 'الرصيد الحالي', value: `${points[interaction.user.id]}`, inline: true },
              { name: 'التذكرة', value: `#${formattedNumber}`, inline: true }
            )
            .setTimestamp()
        );

        return interaction.reply({
          content:
            `تم استلام التذكرة بواسطة ${interaction.user} وتم منشن <@${meta.openerId}>.\n` +
            `الكتابة الآن متاحة لصاحب التذكرة والإداري المستلم فقط.`,
          allowedMentions: {
            users: [interaction.user.id, meta.openerId],
          },
        });
      }

      if (interaction.customId === 'reset_ticket_btn') {
        const meta = getTicketMeta(interaction.channelId);

        if (!meta) {
          return interaction.reply({
            content: 'هذه القناة ليست تذكرة مسجلة.',
            flags: MessageFlags.Ephemeral,
          });
        }

        if (!canManageTicket(interaction.member, meta)) {
          return interaction.reply({
            content: 'ليس لديك صلاحية عمل ريست لهذه التذكرة.',
            flags: MessageFlags.Ephemeral,
          });
        }

        return resetTicket(interaction, meta);
      }

      if (interaction.customId === 'close_ticket_btn') {
        const meta = getTicketMeta(interaction.channelId);

        if (!meta) {
          return interaction.reply({
            content: 'هذه القناة ليست تذكرة مسجلة.',
            flags: MessageFlags.Ephemeral,
          });
        }

        if (!canManageTicket(interaction.member, meta)) {
          return interaction.reply({
            content: 'ليس لديك صلاحية إغلاق هذه التذكرة.',
            flags: MessageFlags.Ephemeral,
          });
        }

        await interaction.reply({
          content: 'سيتم إغلاق التذكرة خلال 4 ثوانٍ...',
          flags: MessageFlags.Ephemeral,
        });

        await closeTicket(interaction.channel, meta, interaction.user);
      }
    }
  } catch (err) {
    console.error('Interaction error:', err);

    await sendLog(
      interaction.guild,
      'system',
      new EmbedBuilder()
        .setColor(LIGHT_BLUE)
        .setTitle('خطأ في التفاعل')
        .setDescription(`\`\`\`${String(err.message || err).slice(0, 1800)}\`\`\``)
        .setTimestamp()
    );

    const message = err.message || 'حدث خطأ أثناء تنفيذ الطلب.';
    if (interaction.isRepliable()) {
      if (interaction.deferred) {
        await interaction.editReply(message).catch(() => {});
      } else if (!interaction.replied) {
        await interaction.reply({ content: message, flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    }
  }
});

process.on('SIGTERM', () => {
  console.log('Received SIGTERM, shutting down gracefully...');
  client.destroy();
  process.exit(0);
});

client.login(TOKEN);
