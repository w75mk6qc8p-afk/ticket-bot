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

function bannerEmbed(title, description, color = 0xc49a35) {
  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .setDescription(description)
    .setFooter({ text: '7RT CITY • Ticket System' });

  if (fs.existsSync(BANNER_FILE)) {
    embed.setImage('attachment://banner.jpg');
  }

  return embed;
}

function isUpperStaff(member) {
  if (!member) return false;

  return (
    member.permissions.has(PermissionFlagsBits.Administrator) ||
    (STAFF_ROLE_ID && member.roles.cache.has(STAFF_ROLE_ID))
  );
}

function canClaimType(member, type) {
  if (!member) return false;

  if (type === 'partnership') {
    return isUpperStaff(member);
  }

  if (type === 'support') {
    return (
      isUpperStaff(member) ||
      member.roles.cache.has(SUPPORT_ROLE_ID)
    );
  }

  if (type === 'censorship') {
    return (
      isUpperStaff(member) ||
      member.roles.cache.has(CENSORSHIP_ROLE_ID)
    );
  }

  return false;
}

function canManageTicket(member, meta) {
  return isUpperStaff(member) || canClaimType(member, meta.type);
}

async function getOrCreateCategory(guild, name, type) {
  let category = guild.channels.cache.find(
    ch =>
      ch.type === ChannelType.GuildCategory &&
      ch.name === name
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

  if (STAFF_ROLE_ID) {
    overwrites.push({
      id: STAFF_ROLE_ID,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
      ],
    });
  }

  if (type === 'support') {
    overwrites.push({
      id: SUPPORT_ROLE_ID,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
      ],
    });
  } else if (type === 'censorship') {
    overwrites.push({
      id: CENSORSHIP_ROLE_ID,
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
          .setEmoji('🛠️'),

        new StringSelectMenuOptionBuilder()
          .setLabel('طلب رقابي')
          .setDescription('افتح تذكرة للرقابة')
          .setValue('censorship')
          .setEmoji('🟢'),

        new StringSelectMenuOptionBuilder()
          .setLabel('طلب شراكة أو إعلان')
          .setDescription('طلبات الشراكة والإعلانات')
          .setValue('partnership')
          .setEmoji('👑')
      )
  );
}

function ticketButtons() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('claim_ticket')
      .setLabel('استلام')
      .setEmoji('💼')
      .setStyle(ButtonStyle.Success),

    new ButtonBuilder()
      .setCustomId('ticket_admin_options')
      .setLabel('خيارات التذكرة')
      .setEmoji('🗃️')
      .setStyle(ButtonStyle.Secondary)
  );
}

function ticketAdminMenu() {
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId('ticket_manage_menu')
      .setPlaceholder('اختر خيار إدارة التذكرة')
      .addOptions(
        {
          label: 'إغلاق بسبب',
          description: 'إغلاق التذكرة مع كتابة السبب',
          value: 'close_reason',
          emoji: '🔒',
        },
        {
          label: 'إضافة شخص للتذكرة',
          description: 'السماح لعضو بدخول التذكرة',
          value: 'add_user',
          emoji: '👥',
        },
        {
          label: 'تذكير عبر الرسائل للعضو',
          description: 'إرسال رسالة خاصة لصاحب التذكرة',
          value: 'remind_user',
          emoji: '📩',
        },
        {
          label: 'طلب نسخة من التذكرة',
          description: 'إنشاء ملف نصي بسجل المحادثة',
          value: 'transcript',
          emoji: '📄',
        }
      )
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
    t =>
      t.guildId === guild.id &&
      t.openerId === opener.id &&
      t.type === type
  );

  if (
    alreadyOpen &&
    guild.channels.cache.has(alreadyOpen.channelId)
  ) {
    return interaction.reply({
      content: `لديك تذكرة مفتوحة من هذا النوع بالفعل: <#${alreadyOpen.channelId}>`,
      ephemeral: true,
    });
  }

  const category = await getOrCreateCategory(
    guild,
    config.category,
    type
  );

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

  if (STAFF_ROLE_ID) {
    overwrites.push({
      id: STAFF_ROLE_ID,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
      ],
    });
  }

  if (config.role) {
    overwrites.push({
      id: config.role,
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
    content: `${opener} ${config.mention}\n`,
    embeds: [
      bannerEmbed(
        config.title,
        `تم فتح التذكرة بواسطة ${opener}.\nاختر **خيارات التذكرة** للإدارة، أو اضغط **استلام** إذا كنت من الإدارة المختصة.`
      ),
    ],
    components: [ticketButtons()],
    files: files ? [files] : [],
    allowedMentions: {
      users: [opener.id],
      roles: config.role ? [config.role] : [],
      parse: type === 'partnership' ? ['everyone'] : [],
    },
  });

  await interaction.reply({
    content: `تم فتح تذكرتك بنجاح: ${channel}`,
    ephemeral: true,
  });
}

async function closeTicket(channel, meta, reason, closedBy) {
  const embed = new EmbedBuilder()
    .setColor(0xc0392b)
    .setTitle('تم إغلاق التذكرة')
    .addFields(
      {
        name: 'صاحب التذكرة',
        value: `<@${meta.openerId}>`,
        inline: true,
      },
      {
        name: 'بواسطة',
        value: `${closedBy}`,
        inline: true,
      },
      {
        name: 'السبب',
        value: reason || 'لم يتم تحديد سبب',
        inline: false,
      }
    )
    .setTimestamp();

  await channel.send({ embeds: [embed] }).catch(() => {});

  const allTickets = loadTickets();
  delete allTickets[channel.id];
  saveTickets(allTickets);

  ticketMeta.delete(channel.id);

  setTimeout(() => {
    channel.delete('Ticket closed').catch(() => {});
  }, 5000);
}

async function createTranscript(channel) {
  const messages = [];
  let before;

  for (let page = 0; page < 10; page++) {
    const batch = await channel.messages.fetch({
      limit: 100,
      ...(before ? { before } : {}),
    });

    if (!batch.size) break;

    messages.push(...batch.values());
    before = batch.last().id;

    if (batch.size < 100) break;
  }

  messages.sort(
    (a, b) => a.createdTimestamp - b.createdTimestamp
  );

  const text = messages.map(m => {
    const time = new Date(m.createdTimestamp).toISOString();
    const content = m.content || '[مرفق أو Embed بدون نص]';
    const attachments = [...m.attachments.values()]
      .map(a => a.url)
      .join(' ');

    return `[${time}] ${m.author.tag}: ${content}${
      attachments ? ` | Attachments: ${attachments}` : ''
    }`;
  }).join('\n');

  return Buffer.from(
    text || 'لا توجد رسائل في التذكرة.',
    'utf8'
  );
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
      .setDefaultMemberPermissions(
        PermissionFlagsBits.ManageGuild
      ),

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

    await rest.put(
      Routes.applicationCommands(CLIENT_ID),
      { body: commands }
    );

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

        await interaction.reply({
          embeds: [
            bannerEmbed(
              '7RT CITY',
              'افضل سيرفر عربي • Kings of RP\n\nاضغط **خيارات التذكرة** واختر نوع التذكرة من القائمة.'
            ),
          ],
          components: [ticketTypeMenu()],
          files: files ? [files] : [],
        });

        return;
      }

      if (interaction.commandName === 'points') {
        const target =
          interaction.options.getUser('user') ||
          interaction.user;

        const points = loadPoints();

        return interaction.reply({
          content: `نقاط ${target}: **${points[target.id] || 0}**`,
          ephemeral: true,
        });
      }
    }

    if (interaction.isStringSelectMenu()) {
      if (interaction.customId === 'ticket_type_menu') {
        return openTicket(
          interaction,
          interaction.values[0]
        );
      }

      if (interaction.customId === 'ticket_manage_menu') {
        const meta =
          ticketMeta.get(interaction.channelId) ||
          loadTickets()[interaction.channelId];

        if (!meta) {
          return interaction.reply({
            content: 'هذه القناة ليست تذكرة مسجلة.',
            ephemeral: true,
          });
        }

        if (!canManageTicket(interaction.member, meta)) {
          return interaction.reply({
            content: 'خيارات الإدارة مخصصة للإدارة المختصة فقط.',
            ephemeral: true,
          });
        }

        const choice = interaction.values[0];

        if (choice === 'close_reason') {
          const modal = new ModalBuilder()
            .setCustomId('close_ticket_modal')
            .setTitle('إغلاق التذكرة');

          const input = new TextInputBuilder()
            .setCustomId('close_reason')
            .setLabel('اكتب سبب إغلاق التذكرة')
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(true)
            .setMaxLength(500);

          modal.addComponents(
            new ActionRowBuilder().addComponents(input)
          );

          return interaction.showModal(modal);
        }

        if (choice === 'add_user') {
          const modal = new ModalBuilder()
            .setCustomId('add_ticket_user_modal')
            .setTitle('إضافة شخص للتذكرة');

          const input = new TextInputBuilder()
            .setCustomId('user_id')
            .setLabel('اكتب ID العضو أو منشنه')
            .setStyle(TextInputStyle.Short)
            .setRequired(true);

          modal.addComponents(
            new ActionRowBuilder().addComponents(input)
          );

          return interaction.showModal(modal);
        }

        if (choice === 'remind_user') {
          const user = await client.users.fetch(meta.openerId);

          await user.send(
            `تذكير: الإدارة تنتظرك في تذكرتك داخل سيرفر ${interaction.guild.name}.\n<#${interaction.channelId}>`
          ).catch(() => {
            throw new Error(
              'تعذر إرسال الخاص للعضو، قد تكون رسائله الخاصة مغلقة.'
            );
          });

          return interaction.reply({
            content: 'تم إرسال التذكير للعضو عبر الخاص.',
            ephemeral: true,
          });
        }

        if (choice === 'transcript') {
          await interaction.deferReply({ ephemeral: true });

          const buffer = await createTranscript(
            interaction.channel
          );

          const file = new AttachmentBuilder(buffer, {
            name: `ticket-${interaction.channel.name}.txt`,
          });

          return interaction.editReply({
            content: 'تم تجهيز نسخة المحادثة:',
            files: [file],
          });
        }
      }
    }

    if (interaction.isButton()) {
      if (interaction.customId === 'claim_ticket') {
        const meta =
          ticketMeta.get(interaction.channelId) ||
          loadTickets()[interaction.channelId];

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

        const points = loadPoints();

        points[interaction.user.id] =
          (points[interaction.user.id] || 0) + 1;

        savePoints(points);

        return interaction.reply({
          content: `تم استلام التذكرة بواسطة ${interaction.user} وتمت إضافة نقطة له.`,
        });
      }

      if (interaction.customId === 'ticket_admin_options') {
        const meta =
          ticketMeta.get(interaction.channelId) ||
          loadTickets()[interaction.channelId];

        if (!meta) {
          return interaction.reply({
            content: 'هذه القناة ليست تذكرة مسجلة.',
            ephemeral: true,
          });
        }

        if (!canManageTicket(interaction.member, meta)) {
          return interaction.reply({
            content: 'هذه القائمة للإدارة المختصة فقط.',
            ephemeral: true,
          });
        }

        return interaction.reply({
          content: 'اختر خياراً من القائمة أدناه:',
          components: [ticketAdminMenu()],
          ephemeral: true,
        });
      }
    }

    if (interaction.isModalSubmit()) {
      const meta =
        ticketMeta.get(interaction.channelId) ||
        loadTickets()[interaction.channelId];

      if (!meta || !canManageTicket(interaction.member, meta)) {
        return interaction.reply({
          content: 'لا تملك صلاحية إدارة هذه التذكرة.',
          ephemeral: true,
        });
      }

      if (interaction.customId === 'close_ticket_modal') {
        const reason =
          interaction.fields.getTextInputValue('close_reason');

        await interaction.reply({
          content: 'سيتم إغلاق التذكرة خلال 5 ثوانٍ...',
          ephemeral: true,
        });

        await closeTicket(
          interaction.channel,
          meta,
          reason,
          interaction.user
        );

        return;
      }

      if (interaction.customId === 'add_ticket_user_modal') {
        const raw =
          interaction.fields.getTextInputValue('user_id').trim();

        const id = raw.replace(/[<@!>]/g, '');

        if (!/^\d{17,20}$/.test(id)) {
          return interaction.reply({
            content: 'أرسل ID صحيحاً أو منشن عضو.',
            ephemeral: true,
          });
        }

        const member = await interaction.guild.members
          .fetch(id)
          .catch(() => null);

        if (!member) {
          return interaction.reply({
            content: 'لم أجد هذا العضو في السيرفر.',
            ephemeral: true,
          });
        }

        await interaction.channel.permissionOverwrites.edit(
          member.id,
          {
            ViewChannel: true,
            SendMessages: true,
            ReadMessageHistory: true,
            AttachFiles: true,
          }
        );

        return interaction.reply({
          content: `تمت إضافة ${member} إلى التذكرة.`,
          ephemeral: true,
        });
      }
    }
  } catch (err) {
    console.error('Interaction error:', err);

    const message =
      err.message || 'حدث خطأ أثناء تنفيذ الطلب.';

    if (
      interaction.isRepliable() &&
      !interaction.replied &&
      !interaction.deferred
    ) {
      await interaction.reply({
        content: message,
        ephemeral: true,
      }).catch(() => {});
    }
  }
});

client.login(TOKEN);
