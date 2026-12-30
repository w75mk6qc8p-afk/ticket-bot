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
} = require('discord.js');

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const STAFF_ROLE_ID = process.env.STAFF_ROLE_ID;
const POINTS_FILE = path.join(__dirname, 'points.json');

if (!TOKEN || !CLIENT_ID) {
  console.error('Missing DISCORD_TOKEN or CLIENT_ID in environment variables.');
  process.exit(1);
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds],
});

function loadPoints() {
  try {
    if (!fs.existsSync(POINTS_FILE)) {
      fs.writeFileSync(POINTS_FILE, '{}', 'utf8');
      return {};
    }
    const raw = fs.readFileSync(POINTS_FILE, 'utf8').trim();
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function savePoints(data) {
  fs.writeFileSync(POINTS_FILE, JSON.stringify(data, null, 2), 'utf8');
}

const commands = [
  new SlashCommandBuilder()
    .setName('stup')
    .setDescription('إرسال لوحة فتح التذاكر')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder()
    .setName('points')
    .setDescription('عرض نقاط إداري')
    .addUserOption((opt) =>
      opt.setName('user').setDescription('الإداري (اختياري)').setRequired(false)
    ),
].map((cmd) => cmd.toJSON());

async function registerCommands() {
  const rest = new REST({ version: '10' }).setToken(TOKEN);
  await rest.put(Routes.applicationCommands(CLIENT_ID), { body: commands });
  console.log('Slash commands registered globally.');
}

client.once('ready', async () => {
  console.log(`Logged in as ${client.user.tag}`);
  try {
    await registerCommands();
  } catch (err) {
    console.error('Failed to register slash commands:', err);
  }
});

client.on('interactionCreate', async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === 'stup') {
        const embed = new EmbedBuilder()
          .setTitle('نظام التذاكر')
          .setDescription('اضغط على الزر بالأسفل لفتح تذكرة جديدة.')
          .setColor(0x5865f2);

        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId('open_ticket')
            .setLabel('فتح تذكرة')
            .setStyle(ButtonStyle.Primary)
        );

        await interaction.reply({ embeds: [embed], components: [row] });
        return;
      }

      if (interaction.commandName === 'points') {
        const target = interaction.options.getUser('user') || interaction.user;
        const points = loadPoints();
        const count = points[target.id] || 0;
        await interaction.reply({
          content: `نقاط ${target}: **${count}**`,
          ephemeral: true,
        });
      }
      return;
    }

    if (interaction.isButton()) {
      if (interaction.customId === 'open_ticket') {
        const overwrites = [
          {
            id: interaction.guild.roles.everyone.id,
            deny: [PermissionFlagsBits.ViewChannel],
          },
          {
            id: interaction.user.id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory,
            ],
          },
          {
            id: client.user.id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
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

        const channel = await interaction.guild.channels.create({
          name: `ticket-${interaction.user.username}`.slice(0, 90),
          type: ChannelType.GuildText,
          permissionOverwrites: overwrites,
        });

        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId('claim_ticket')
            .setLabel('استلام التذكرة')
            .setStyle(ButtonStyle.Success),
          new ButtonBuilder()
            .setCustomId('close_ticket')
            .setLabel('إغلاق التذكرة')
            .setStyle(ButtonStyle.Danger)
        );

        await channel.send({
          content: `${interaction.user} ${STAFF_ROLE_ID ? `<@&${STAFF_ROLE_ID}>` : ''}`,
          components: [row],
        });

        await interaction.reply({
          content: `تم إنشاء تذكرتك: ${channel}`,
          ephemeral: true,
        });
        return;
      }

      if (interaction.customId === 'claim_ticket') {
        if (STAFF_ROLE_ID && !interaction.member.roles.cache.has(STAFF_ROLE_ID)) {
          await interaction.reply({ content: 'هذا الزر للإداريين فقط.', ephemeral: true });
          return;
        }

        const points = loadPoints();
        points[interaction.user.id] = (points[interaction.user.id] || 0) + 1;
        savePoints(points);

        await interaction.reply({
          content: `تم استلام التذكرة بواسطة ${interaction.user} (+1 نقطة).`,
        });
        return;
      }

      if (interaction.customId === 'close_ticket') {
        await interaction.reply({ content: 'سيتم إغلاق التذكرة خلال 3 ثوانٍ...' });
        setTimeout(() => {
          interaction.channel.delete().catch(() => {});
        }, 3000);
      }
    }
  } catch (err) {
    console.error('Interaction error:', err);
    if (!interaction.replied && !interaction.deferred) {
      await interaction.reply({ content: 'حدث خطأ أثناء تنفيذ الطلب.', ephemeral: true }).catch(() => {});
    }
  }
});

client.login(TOKEN);
