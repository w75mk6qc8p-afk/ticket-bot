const fs = require('fs');
const fsp = require('fs/promises');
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

const POINTS_FILE = path.join(__dirname, 'points.json');
const TICKETS_FILE = path.join(__dirname, 'tickets.json');
const BANNER_FILE = path.join(__dirname, 'banner.jpg');

if (!TOKEN || !CLIENT_ID) {
  console.error('Missing DISCORD_TOKEN or CLIENT_ID in environment variables.');
  process.exit(1);
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds],
});

// كاش في الذاكرة للسرعة + حفظ على القرص
let pointsCache = {};
let ticketsCache = {};
let bannerBuffer = null;
const categoryCache = new Map();
const busyInteractions = new Set();

function loadJsonSync(filePath, fallback = {}) {
  try {
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, JSON.stringify(fallback, null, 2), 'utf8');
      return { ...fallback };
    }
    const raw = fs.readFileSync(filePath, 'utf8').trim();
    return raw ? JSON.parse(raw) : { ...fallback };
  } catch {
    return { ...fallback };
  }
}

let writeQueue = Promise.resolve();
function saveJsonAsync(filePath, data) {
  const payload = JSON.stringify(data, null, 2);
  writeQueue = writeQueue
    .then(() => fsp.writeFile(filePath, payload, 'utf8'))
    .catch((err) => console.error(`Failed saving ${path.basename(filePath)}:`, err));
  return writeQueue;
}

function loadBanner() {
  try {
    if (fs.existsSync(BANNER_FILE)) {
      bannerBuffer = fs.readFileSync(BANNER_FILE);
    }
  } catch (err) {
    console.error('Failed loading banner.jpg:', err);
  }
}

function getBannerAttachment() {
  if (!bannerBuffer) return null;
  return new AttachmentBuilder(bannerBuffer, { name: 'banner.jpg' });
}

function buildBannerEmbed(title, description, color = 0x2b82d9) {
  const embed = new EmbedBuilder()
    .setTitle(title)
    .setDescription(description)
    .setColor(color);
  if (bannerBuffer) {
    embed.setImage('attachment://banner.jpg');
  }
  return embed;
}

function isUpperStaff(member) {
  if (!member) return false;
  if (member.permissions?.has(PermissionFlagsBits.Administrator)) return true;
  if (STAFF_ROLE_ID && member.roles?.cache?.has(STAFF_ROLE_ID)) return true;
  return false;
}

function canClaimType(member, type) {
  if (!member) return false;
  if (type === 'partnership') return isUpperStaff(member);
  if (type === 'support') {
    return isUpperStaff(member) || member.roles?.cache?.has(SUPPORT_ROLE_ID);
  }
  if (type === 'censorship') {
    return isUpperStaff(member) || member.roles?.cache?.has(CENSORSHIP_ROLE_ID);
  }
  return false;
}

async function getOrCreateCategory(guild, name, type) {
  const cacheKey = `${guild.id}:${name}`;
  const cachedId = categoryCache.get(cacheKey);
  if (cachedId) {
    const cached = guild.channels.cache.get(cachedId);
    if (cached) return cached;
  }

  const existing = guild.channels.cache.find(
    (ch) => ch.type === ChannelType.GuildCategory && ch.name === name
  );
  if (existing) {
    categoryCache.set(cacheKey, existing.id);
    return existing;
  }

  const overwrites = [
    {
      id: guild.roles.everyone.id,
      deny: [PermissionFlagsBits.ViewChannel],
    },
    {
      id: client.user.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.ManageChannels,
        PermissionFlagsBits.SendMessages,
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

  if (type === 'support' && SUPPORT_ROLE_ID) {
    overwrites.push({
      id: SUPPORT_ROLE_ID,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
      ],
    });
  }

  if (type === 'censorship' && CENSORSHIP_ROLE_ID) {
    overwrites.push({
      id: CENSORSHIP_ROLE_ID,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
      ],
    });
  }

  const created = await guild.channels.create({
    name,
    type: ChannelType.GuildCategory,
    permissionOverwrites: overwrites,
  });

  categoryCache.set(cacheKey, created.id);
  return created;
}

const commands = [
  new SlashCommandBuilder()
    .setName('stup')
    .setDescription('إرسال لوحة التذاكر الرئيسية')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder()
    .setName('points')
    .setDescription('عرض نقاط إداري')
    .addUserOption((opt) =>
      opt.setName('user').setDescription('الإداري (اختياري)').setRequired(false)
    ),
].map((cmd) => cmd.toJSON());

async function registerCommandsIfNeeded() {
  if (process.env.REGISTER_COMMANDS !== 'true') return;
  const rest = new REST({ version: '10' }).setToken(TOKEN);
  await rest.put(Routes.applicationCommands(CLIENT_ID), { body: commands });
  console.log('Slash commands registered globally.');
}

client.once('clientReady', async () => {
  pointsCache = loadJsonSync(POINTS_FILE, {});
  ticketsCache = loadJsonSync(TICKETS_FILE, {});
  loadBanner();

  console.log(`Logged in as ${client.user.tag}`);

  registerCommandsIfNeeded().catch((err) =>
    console.error('Failed to register slash commands:', err)
  );
});

client.on('interactionCreate', async (interaction) => {
  if (interaction.isButton() && busyInteractions.has(`${interaction.channelId}:${interaction.user.id}:${interaction.customId}`)) {
    return;
  }

  const lockKey = interaction.isButton()
    ? `${interaction.channelId}:${interaction.user.id}:${interaction.customId}`
    : null;

  if (lockKey) busyInteractions.add(lockKey);

  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === 'stup') {
        await interaction.deferReply({ ephemeral: true });

        const attachment = getBannerAttachment();
        const embed = buildBannerEmbed(
          '7RT CITY — نظام التذاكر',
          'اضغط على زر **منيو** بالأسفل لاختيار نوع التذكرة المناسبة.'
        );
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId('open_menu')
            .setLabel('منيو')
            .setStyle(ButtonStyle.Primary)
        );

        await interaction.channel.send({
          embeds: [embed],
          components: [row],
          files: attachment ? [attachment] : [],
        });

        await interaction.editReply({ content: 'تم إرسال اللوحة.' });
        return;
      }

      if (interaction.commandName === 'points') {
        const target = interaction.options.getUser('user') || interaction.user;
        const count = pointsCache[target.id] || 0;
        await interaction.reply({
          content: `نقاط ${target}: **${count}**`,
          ephemeral: true,
        });
      }
      return;
    }

    if (!interaction.isButton()) return;

    if (interaction.customId === 'open_menu') {
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('ticket_support')
          .setLabel('الدعم الفني')
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId('ticket_censorship')
          .setLabel('طلب رقابي')
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId('ticket_partnership')
          .setLabel('طلب شراكه او اعلان')
          .setStyle(ButtonStyle.Success)
      );

      await interaction.reply({
        content: 'اختر نوع التذكرة المطلوبة:',
        components: [row],
        ephemeral: true,
      });
      return;
    }

    if (
      interaction.customId === 'ticket_support' ||
      interaction.customId === 'ticket_censorship' ||
      interaction.customId === 'ticket_partnership'
    ) {
      await interaction.deferReply({ ephemeral: true });

      const guild = interaction.guild;
      const opener = interaction.user;

      let type = 'support';
      let categoryName = 'Support Ticket 📋';
      let mentionText = `${opener} <@&${SUPPORT_ROLE_ID}>`;
      let title = 'تذكرة دعم فني';
      let prefix = 'support';

      if (interaction.customId === 'ticket_censorship') {
        type = 'censorship';
        categoryName = 'Censorship Ticket';
        mentionText = `${opener} <@&${CENSORSHIP_ROLE_ID}>`;
        title = 'تذكرة طلب رقابي';
        prefix = 'censorship';
      } else if (interaction.customId === 'ticket_partnership') {
        type = 'partnership';
        categoryName = 'طلب شراكه او اعلانات';
        mentionText = `${opener} @here`;
        title = 'تذكرة طلب شراكة أو إعلان';
        prefix = 'partner';
      }

      const category = await getOrCreateCategory(guild, categoryName, type);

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

      const cleanName = `${prefix}-${opener.username}`
        .toLowerCase()
        .replace(/[^a-z0-9-_]/g, '')
        .slice(0, 90) || `${prefix}-${opener.id}`;

      const channel = await guild.channels.create({
        name: cleanName,
        type: ChannelType.GuildText,
        parent: category.id,
        permissionOverwrites: overwrites,
      });

      ticketsCache[channel.id] = {
        openerId: opener.id,
        type,
        claimedBy: null,
      };
      saveJsonAsync(TICKETS_FILE, ticketsCache);

      const attachment = getBannerAttachment();
      const embed = buildBannerEmbed(
        title,
        `تم فتح التذكرة بواسطة ${opener}.\nانتظر استلام الإدارة المختصة.`
      );

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('claim_ticket')
          .setLabel('استلام')
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId('close_ticket')
          .setLabel('إغلاق التذكرة')
          .setStyle(ButtonStyle.Danger)
      );

      await channel.send({
        content: mentionText,
        embeds: [embed],
        components: [row],
        files: attachment ? [attachment] : [],
        allowedMentions: {
          parse: type === 'partnership' ? ['everyone'] : [],
          users: [opener.id],
          roles:
            type === 'support'
              ? [SUPPORT_ROLE_ID]
              : type === 'censorship'
                ? [CENSORSHIP_ROLE_ID]
                : [],
        },
      });

      await interaction.editReply({
        content: `تم فتح تذكرتك: ${channel}`,
      });
      return;
    }

    if (interaction.customId === 'claim_ticket') {
      const meta = ticketsCache[interaction.channel.id];
      const member = interaction.member;

      if (!meta) {
        await interaction.reply({
          content: 'تعذر التحقق من بيانات التذكرة.',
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
          content: 'لا يمكنك استلام تذكرة قمت بفتحها بنفسك.',
          ephemeral: true,
        });
        return;
      }

      if (meta.claimedBy) {
        await interaction.reply({
          content: `تم استلام هذه التذكرة مسبقاً بواسطة <@${meta.claimedBy}>.`,
          ephemeral: true,
        });
        return;
      }

      meta.claimedBy = interaction.user.id;
      pointsCache[interaction.user.id] = (pointsCache[interaction.user.id] || 0) + 1;

      await interaction.reply({
        content: `تم استلام التذكرة بواسطة ${interaction.user} وتمت إضافة نقطة له.`,
      });

      saveJsonAsync(TICKETS_FILE, ticketsCache);
      saveJsonAsync(POINTS_FILE, pointsCache);
      return;
    }

    if (interaction.customId === 'close_ticket') {
      await interaction.reply({ content: 'سيتم إغلاق التذكرة خلال 3 ثوانٍ...' });
      delete ticketsCache[interaction.channel.id];
      saveJsonAsync(TICKETS_FILE, ticketsCache);

      setTimeout(() => {
        interaction.channel.delete().catch(() => {});
      }, 3000);
    }
  } catch (err) {
    console.error('Interaction error:', err);
    try {
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply({ content: 'حدث خطأ أثناء تنفيذ الطلب.' });
      } else {
        await interaction.reply({ content: 'حدث خطأ أثناء تنفيذ الطلب.', ephemeral: true });
      }
    } catch {}
  } finally {
    if (lockKey) busyInteractions.delete(lockKey);
  }
});

process.on('unhandledRejection', (err) => console.error('Unhandled rejection:', err));
process.on('uncaughtException', (err) => console.error('Uncaught exception:', err));

client.login(TOKEN);
