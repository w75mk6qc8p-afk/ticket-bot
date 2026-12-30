const fs = require('fs');
const path = require('path');
const {
  Client,
  GatewayIntentBits,
  SlashCommandBuilder,
  REST,
  Routes,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ChannelType,
  PermissionFlagsBits,
  MessageFlags
} = require('discord.js');

const TOKEN = process.env.DISCORD_TOKEN || 'حط_التوكن_هنا';
const CLIENT_ID = process.env.CLIENT_ID || 'حط_CLIENT_ID_هنا';
const STAFF_ROLE_ID = process.env.STAFF_ROLE_ID || 'حط_رتبة_العليا_هنا';

const POINTS_FILE = path.join(__dirname, 'points.json');
const CONFIG_FILE = path.join(__dirname, 'ticket-config.json');

function loadJson(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function saveJson(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

const claimedTickets = new Set();

const commands = [
  new SlashCommandBuilder()
    .setName('stup')
    .setDescription('إعداد لوحة التذاكر بالصورة والرتب')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addAttachmentOption(opt =>
      opt.setName('banner').setDescription('صورة لوحة التذاكر (مثل الصورة الأولى)').setRequired(true)
    )
    .addIntegerOption(opt =>
      opt.setName('count').setDescription('كم تذكرة تبي؟ (من 1 إلى 5)').setMinValue(1).setMaxValue(5).setRequired(true)
    )
    .addStringOption(opt => opt.setName('type1').setDescription('اسم التذكرة 1 (مثال: الدعم الفني)').setRequired(true))
    .addRoleOption(opt => opt.setName('role1').setDescription('رتبة المنشن للتذكرة 1').setRequired(true))
    .addStringOption(opt => opt.setName('type2').setDescription('اسم التذكرة 2 (مثال: طلب رقابي)').setRequired(false))
    .addRoleOption(opt => opt.setName('role2').setDescription('رتبة المنشن للتذكرة 2').setRequired(false))
    .addStringOption(opt => opt.setName('type3').setDescription('اسم التذكرة 3 (مثال: شراكة وإعلانات)').setRequired(false))
    .addRoleOption(opt => opt.setName('role3').setDescription('رتبة المنشن للتذكرة 3').setRequired(false))
    .addStringOption(opt => opt.setName('type4').setDescription('اسم التذكرة 4').setRequired(false))
    .addRoleOption(opt => opt.setName('role4').setDescription('رتبة المنشن للتذكرة 4').setRequired(false))
    .addStringOption(opt => opt.setName('type5').setDescription('اسم التذكرة 5').setRequired(false))
    .addRoleOption(opt => opt.setName('role5').setDescription('رتبة المنشن للتذكرة 5').setRequired(false)),

  new SlashCommandBuilder()
    .setName('points')
    .setDescription('عرض نقاط الإداري')
    .addUserOption(opt => opt.setName('user').setDescription('الإداري (اختياري)').setRequired(false)),

  new SlashCommandBuilder()
    .setName('points-add')
    .setDescription('إضافة نقاط لإداري (للإدارة العليا)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addUserOption(opt => opt.setName('user').setDescription('الإداري').setRequired(true))
    .addIntegerOption(opt => opt.setName('amount').setDescription('عدد النقاط').setMinValue(1).setRequired(true)),

  new SlashCommandBuilder()
    .setName('points-remove')
    .setDescription('خصم نقاط من إداري (للإدارة العليا)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addUserOption(opt => opt.setName('user').setDescription('الإداري').setRequired(true))
    .addIntegerOption(opt => opt.setName('amount').setDescription('عدد النقاط').setMinValue(1).setRequired(true))
].map(c => c.toJSON());

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once('ready', async () => {
  const rest = new REST({ version: '10' }).setToken(TOKEN);
  await rest.put(Routes.applicationCommands(CLIENT_ID), { body: commands });
  console.log(`Logged in as ${client.user.tag}`);
});

function hasHigherStaff(member) {
  return (
    member.permissions.has(PermissionFlagsBits.Administrator) ||
    (STAFF_ROLE_ID && member.roles.cache.has(STAFF_ROLE_ID))
  );
}

client.on('interactionCreate', async interaction => {
  if (interaction.isChatInputCommand()) {
    if (interaction.commandName === 'stup') {
      const banner = interaction.options.getAttachment('banner', true);
      const count = interaction.options.getInteger('count', true);

      const types = [];
      for (let i = 1; i <= count; i++) {
        const label = interaction.options.getString(`type${i}`);
        const role = interaction.options.getRole(`role${i}`);
        if (!label || !role) {
          return interaction.reply({
            content: `لازم تحدد اسم ورتبة للتذكرة رقم ${i}.`,
            flags: MessageFlags.Ephemeral
          });
        }
        types.push({
          id: `ticket_${i}`,
          label,
          roleId: role.id
        });
      }

      const config = loadJson(CONFIG_FILE, {});
      config[interaction.guildId] = {
        bannerUrl: banner.url,
        types
      };
      saveJson(CONFIG_FILE, config);

      const embed = new EmbedBuilder().setImage(banner.url);

      const menu = new StringSelectMenuBuilder()
        .setCustomId('ticket_select')
        .setPlaceholder('اختر خيار التذكرة')
        .addOptions(
          types.map(t => ({
            label: t.label,
            value: t.id
          }))
        );

      const row = new ActionRowBuilder().addComponents(menu);

      await interaction.channel.send({ embeds: [embed], components: [row] });
      return interaction.reply({ content: 'تم نشر لوحة التذاكر بنجاح.', flags: MessageFlags.Ephemeral });
    }

    if (interaction.commandName === 'points') {
      const target = interaction.options.getUser('user') || interaction.user;
      const points = loadJson(POINTS_FILE, {});
      const current = points[target.id] || 0;
      return interaction.reply({
        content: `نقاط ${target}: **${current}**`
      });
    }

    if (interaction.commandName === 'points-add' || interaction.commandName === 'points-remove') {
      if (!hasHigherStaff(interaction.member)) {
        return interaction.reply({
          content: 'هذا الأمر للإدارة العليا فقط.',
          flags: MessageFlags.Ephemeral
        });
      }
      const target = interaction.options.getUser('user', true);
      const amount = interaction.options.getInteger('amount', true);
      const points = loadJson(POINTS_FILE, {});
      const current = points[target.id] || 0;

      const updated =
        interaction.commandName === 'points-add'
          ? current + amount
          : Math.max(0, current - amount);

      points[target.id] = updated;
      saveJson(POINTS_FILE, points);

      const actionText = interaction.commandName === 'points-add' ? 'إضافة' : 'خصم';
      return interaction.reply({
        content: `تم ${actionText} **${amount}** نقطة لـ ${target}. الرصيد الحالي: **${updated}**`
      });
    }
  }

  if (interaction.isStringSelectMenu() && interaction.customId === 'ticket_select') {
    const config = loadJson(CONFIG_FILE, {});
    const guildCfg = config[interaction.guildId];
    if (!guildCfg) {
      return interaction.reply({ content: 'إعدادات التذاكر غير موجودة.', flags: MessageFlags.Ephemeral });
    }

    const chosen = guildCfg.types.find(t => t.id === interaction.values[0]);
    if (!chosen) return;

    const channel = await interaction.guild.channels.create({
      name: `ticket-${interaction.user.username}`.toLowerCase().replace(/[^a-z0-9-_]/g, '').slice(0, 90),
      type: ChannelType.GuildText,
      permissionOverwrites: [
        { id: interaction.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
        { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
        { id: chosen.roleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
        { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels] }
      ]
    });

    const embed = new EmbedBuilder().setImage(guildCfg.bannerUrl);
    const claimBtn = new ButtonBuilder()
      .setCustomId(`claim_ticket:${interaction.user.id}:${chosen.roleId}`)
      .setLabel('استلام')
      .setStyle(ButtonStyle.Secondary);

    await channel.send({
      content: `${interaction.user} | <@&${chosen.roleId}>`,
      embeds: [embed],
      components: [new ActionRowBuilder().addComponents(claimBtn)]
    });

    return interaction.reply({
      content: `تم فتح تذكرتك: ${channel}`,
      flags: MessageFlags.Ephemeral
    });
  }

  if (interaction.isButton() && interaction.customId.startsWith('claim_ticket:')) {
    const [, openerId, roleId] = interaction.customId.split(':');
    const isAllowed =
      interaction.member.roles.cache.has(roleId) || hasHigherStaff(interaction.member);

    if (!isAllowed) {
      return interaction.reply({
        content: 'الاستلام مخصص للإدارة المختصة فقط.',
        flags: MessageFlags.Ephemeral
      });
    }

    if (claimedTickets.has(interaction.channelId)) {
      return interaction.reply({
        content: 'التذكرة مستلمة مسبقًا.',
        flags: MessageFlags.Ephemeral
      });
    }

    claimedTickets.add(interaction.channelId);

    const points = loadJson(POINTS_FILE, {});
    points[interaction.user.id] = (points[interaction.user.id] || 0) + 1;
    saveJson(POINTS_FILE, points);

    const disabledRow = new ActionRowBuilder().addComponents(
      ButtonBuilder.from(interaction.component).setDisabled(true).setLabel(`تم الاستلام بواسطة ${interaction.user.username}`)
    );

    await interaction.message.edit({ components: [disabledRow] });
    return interaction.reply({
      content: `تم استلام التذكرة بواسطة ${interaction.user} (نقاطك الحالية: **${points[interaction.user.id]}**).`
    });
  }
});

client.login(TOKEN);
