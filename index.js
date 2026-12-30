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
  EmbedBuilder,
  AttachmentBuilder,
} = require('discord.js');

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const STAFF_ROLE_ID = process.env.STAFF_ROLE_ID;

const SUPPORT_ROLE_ID = '1578785303471198359';
const CENSORSHIP_ROLE_ID = '1576023829803696201';

const EMOJI_SUPPORT = '<:7rt:1587838470292766795>';
const EMOJI_CENSORSHIP = '<a:19:1577610127630929992>';
const EMOJI_PARTNERSHIP = '<:pp521:1584614042788700250>';
const EMOJI_CLAIM = '<:7rt_56:1584690043484770476>';

const BLUE = 0x65C7FF;

const POINTS_FILE = path.join(__dirname, 'points.json');
const BANNER_FILE = path.join(__dirname, 'banner.jpg');

if (!TOKEN || !CLIENT_ID) {
  console.error('Missing DISCORD_TOKEN or CLIENT_ID');
  process.exit(1);
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds],
});

// بيانات التذاكر المفتوحة
const ticketMeta = new Map();

function loadPoints() {
  try {
    if (!fs.existsSync(POINTS_FILE)) {
      fs.writeFileSync(POINTS_FILE, '{}');
      return {};
    }

    return JSON.parse(fs.readFileSync(POINTS_FILE, 'utf8') || '{}');
  } catch {
    return {};
  }
}

function savePoints(data) {
  fs.writeFileSync(POINTS_FILE, JSON.stringify(data, null, 2));
}

function getBannerAttachment() {
  if (!fs.existsSync(BANNER_FILE)) return null;

  return new AttachmentBuilder(BANNER_FILE, {
    name: 'banner.jpg',
  });
}

function buildEmbed(title, description) {
  const embed = new EmbedBuilder()
    .setTitle(title)
    .setDescription(description)
    .setColor(BLUE);

  if (fs.existsSync(BANNER_FILE)) {
    embed.setImage('attachment://banner.jpg');
  }

  return embed;
}

function isUpperStaff(member) {
  if (!member) return false;

  if (member.permissions.has(PermissionFlagsBits.Administrator)) {
    return true;
  }

  return STAFF_ROLE_ID && member.roles.cache.has(STAFF_ROLE_ID);
}

function canClaimType(member, type) {
  if (!member) return false;

  if (isUpperStaff(member)) return true;

  if (type === 'support') {
    return member.roles.cache.has(SUPPORT_ROLE_ID);
  }

  if (type === 'censorship') {
    return member.roles.cache.has(CENSORSHIP_ROLE_ID);
  }

  return false;
}

function getStaffRoles(type) {
  const roles = [];

  if (STAFF_ROLE_ID) roles.push(STAFF_ROLE_ID);

  if (type === 'support') {
    roles.push(SUPPORT_ROLE_ID);
  }

  if (type === 'censorship') {
    roles.push(CENSORSHIP_ROLE_ID);
  }

  return [...new Set(roles.filter(Boolean))];
}

async function getOrCreateCategory(guild, name, type) {
  let category = guild.channels.cache.find(
    ch => ch.type === ChannelType.GuildCategory &&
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

  for (const roleId of getStaffRoles(type)) {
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

// أوامر البوت
const commands = [
  new SlashCommandBuilder()
    .setName('stup')
    .setDescription('إرسال لوحة تذاكر 7RT CITY')
    .setDefaultMemberPermissions(
      PermissionFlagsBits.ManageGuild
    ),

  new SlashCommandBuilder()
    .setName('points')
    .setDescription('عرض نقاط إداري')
    .addUserOption(option =>
      option
        .setName('user')
        .setDescription('الإداري')
        .setRequired(false)
    ),
].map(command => command.toJSON());

async function registerCommands() {
  const rest = new REST({ version: '10' }).setToken(TOKEN);

  await rest.put(
    Routes.applicationCommands(CLIENT_ID),
    { body: commands }
  );

  console.log('Slash commands registered.');
}

client.once('clientReady', async () => {
  console.log(`Logged in as ${client.user.tag}`);

  try {
    await registerCommands();
  } catch (error) {
    console.error(error);
  }
});

client.on('interactionCreate', async interaction => {
  try {
    // أوامر السلاش
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === 'stup') {
        const attachment = getBannerAttachment();

        const embed = buildEmbed(
          '7RT CITY',
          '**أفضل سيرفر عربي • Kings of RP**\n\n' +
          'اضغط خيارات التذكرة واختر نوع التذكرة من القائمة.'
        );

        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId('open_menu')
            .setLabel('خيارات التذكرة')
            .setEmoji('📁')
            .setStyle(ButtonStyle.Secondary)
        );

        await interaction.reply({
          embeds: [embed],
          components: [row],
          files: attachment ? [attachment] : [],
        });

        return;
      }

      if (interaction.commandName === 'points') {
        const target =
          interaction.options.getUser('user') || interaction.user;

        const points = loadPoints();

        await interaction.reply({
          content: `نقاط ${target}: **${points[target.id] || 0}**`,
          ephemeral: true,
        });
      }

      return;
    }

    if (!interaction.isButton()) return;

    // منيو أنواع التذاكر
    if (interaction.customId === 'open_menu') {
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('ticket_support')
          .setLabel('الدعم الفني')
          .setEmoji(EMOJI_SUPPORT)
          .setStyle(ButtonStyle.Primary),

        new ButtonBuilder()
          .setCustomId('ticket_censorship')
          .setLabel('طلب رقابي')
          .setEmoji(EMOJI_CENSORSHIP)
          .setStyle(ButtonStyle.Secondary),

        new ButtonBuilder()
          .setCustomId('ticket_partnership')
          .setLabel('طلب شراكة أو إعلان')
          .setEmoji(EMOJI_PARTNERSHIP)
          .setStyle(ButtonStyle.Success)
      );

      await interaction.reply({
        content: 'اختر نوع التذكرة:',
        components: [row],
        ephemeral: true,
      });

      return;
    }

    // فتح تذكرة جديدة
    if (
      interaction.customId === 'ticket_support' ||
      interaction.customId === 'ticket_censorship' ||
      interaction.customId === 'ticket_partnership'
    ) {
      const guild = interaction.guild;
      const opener = interaction.user;

      let type = 'support';
      let categoryName = 'Support Ticket 📋';
      let title = 'الدعم الفني';
      let prefix = 'support';
      let mentionText = `${opener} <@&${SUPPORT_ROLE_ID}>`;
      let pingRoles = [SUPPORT_ROLE_ID];

      if (interaction.customId === 'ticket_censorship') {
        type = 'censorship';
        categoryName = 'Censorship Ticket';
        title = 'طلب رقابي';
        prefix = 'censorship';

        mentionText = `${opener} <@&${CENSORSHIP_ROLE_ID}>`;
        pingRoles = [CENSORSHIP_ROLE_ID];
      }

      if (interaction.customId === 'ticket_partnership') {
        type = 'partnership';
        categoryName = 'Partnership Ticket';
        title = 'طلب شراكة أو إعلان';
        prefix = 'partner';

        mentionText = `${opener} @here`;
        pingRoles = [];
      }

      const category = await getOrCreateCategory(
        guild,
        categoryName,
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

      for (const roleId of getStaffRoles(type)) {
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
        name: `${prefix}-${opener.username}`
          .toLowerCase()
          .replace(/[^a-z0-9-_]/g, '')
          .slice(0, 90),

        type: ChannelType.GuildText,
        parent: category.id,
        permissionOverwrites: overwrites,
      });

      ticketMeta.set(channel.id, {
        openerId: opener.id,
        type,
        claimedBy: null,
      });

      const attachment = getBannerAttachment();

      const embed = buildEmbed(
        `7RT CITY | ${title}`,
        `**تم فتح التذكرة بواسطة ${opener}**\n\n` +
        'انتظر استلام الإدارة المختصة.\n\n' +
        'يرجى شرح طلبك بشكل واضح.'
      );

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('claim_ticket')
          .setLabel('استلام')
          .setEmoji(EMOJI_CLAIM)
          .setStyle(ButtonStyle.Success),

        new ButtonBuilder()
          .setCustomId('close_ticket')
          .setLabel('إغلاق التذكرة')
          .setEmoji('🔒')
          .setStyle(ButtonStyle.Danger)
      );

      await channel.send({
        content: mentionText,
        embeds: [embed],
        components: [row],
        files: attachment ? [attachment] : [],

        allowedMentions: {
          parse: type === 'partnership' ? ['here'] : [],
          users: [opener.id],
          roles: pingRoles,
        },
      });

      await interaction.reply({
        content: `تم فتح تذكرتك بنجاح: ${channel}`,
        ephemeral: true,
      });

      return;
    }

    // استلام التذكرة
    if (interaction.customId === 'claim_ticket') {
      const channel = interaction.channel;
      const meta = ticketMeta.get(channel.id);
      const member = interaction.member;

      if (!meta) {
        await interaction.reply({
          content: 'تعذر العثور على بيانات التذكرة.',
          ephemeral: true,
        });
        return;
      }

      if (!canClaimType(member, meta.type)) {
        await interaction.reply({
          content: 'هذا الزر مخصص للإدارة المختصة فقط.',
          ephemeral: true,
        });
        return;
      }

      if (interaction.user.id === meta.openerId) {
        await interaction.reply({
          content: 'لا يمكنك استلام تذكرة قمت بفتحها.',
          ephemeral: true,
        });
        return;
      }

      if (meta.claimedBy) {
        await interaction.reply({
          content: `التذكرة مستلمة مسبقاً بواسطة <@${meta.claimedBy}>.`,
          ephemeral: true,
        });
        return;
      }

      meta.claimedBy = interaction.user.id;
      ticketMeta.set(channel.id, meta);

      // منع بقية الإدارة من الكتابة بعد الاستلام
      for (const roleId of getStaffRoles(meta.type)) {
        await channel.permissionOverwrites.edit(roleId, {
          SendMessages: false,
        });
      }

      // السماح للإداري المستلم بالكتابة
      await channel.permissionOverwrites.edit(interaction.user.id, {
        ViewChannel: true,
        SendMessages: true,
        ReadMessageHistory: true,
      });

      // إضافة نقطة للإداري
      const points = loadPoints();

      points[interaction.user.id] =
        (points[interaction.user.id] || 0) + 1;

      savePoints(points);

      await interaction.reply({
        content:
          `تم استلام التذكرة بواسطة ${interaction.user}\n` +
          `تمت إضافة نقطة للإداري.\n` +
          `الآن الكتابة متاحة لصاحب التذكرة والإداري المستلم فقط.`,
      });

      return;
    }

    // إغلاق التذكرة
    if (interaction.customId === 'close_ticket') {
      const channel = interaction.channel;
      const meta = ticketMeta.get(channel.id);

      if (!meta) {
        await interaction.reply({
          content: 'تعذر العثور على بيانات التذكرة.',
          ephemeral: true,
        });
        return;
      }

      const canClose =
        interaction.user.id === meta.openerId ||
        interaction.user.id === meta.claimedBy ||
        isUpperStaff(interaction.member);

      if (!canClose) {
        await interaction.reply({
          content: 'ليس لديك صلاحية إغلاق هذه التذكرة.',
          ephemeral: true,
        });
        return;
      }

      await interaction.reply({
        content: 'سيتم إغلاق التذكرة خلال 3 ثوانٍ...',
      });

      ticketMeta.delete(channel.id);

      setTimeout(() => {
        channel.delete().catch(() => {});
      }, 3000);

      return;
    }

  } catch (error) {
    console.error('Interaction error:', error);

    if (!interaction.replied && !interaction.deferred) {
      await interaction.reply({
        content: 'حدث خطأ أثناء تنفيذ الطلب.',
        ephemeral: true,
      }).catch(() => {});
    }
  }
});

client.login(TOKEN);
