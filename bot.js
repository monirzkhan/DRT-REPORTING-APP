require('dotenv').config();
/**
 * DRT Field Visit Verification & Dashboard Discord Bot (Complete)
 * Dhiofur Rahman Travels — Dhaka Branch & Chattogram Branch
 *
 * Commands:
 * 1. /verify-visit -> Approve or reject a visit (Dhaka: Marketing Manager | Chattogram: Assistant Manager)
 * 2. /report       -> View live Dashboard KPIs, branch comparison, top executives & priority B2B leads
 */

const { Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder, EmbedBuilder } = require('discord.js');

// ============================================================================
// CONFIGURATION (Set via Environment Variables or paste directly below)
// ============================================================================
const DISCORD_TOKEN = process.env.DISCORD_TOKEN || 'PASTE_YOUR_DISCORD_BOT_TOKEN';
const CLIENT_ID = process.env.DISCORD_CLIENT_ID || 'PASTE_YOUR_DISCORD_APP_CLIENT_ID';

// Optional: Add one or both server IDs (comma-separated or array) for instant slash command registration.
// Leave empty ('') to register globally across all servers the bot is invited to.
// Supports comma-separated DISCORD_GUILD_ID or separate DHK_GUILD_ID / CTG_GUILD_ID.
// Leave all empty to auto-register in every server the bot is in.
const GUILD_IDS = [
  ...(process.env.DISCORD_GUILD_ID || '').split(','),
  process.env.DHK_GUILD_ID || '',
  process.env.CTG_GUILD_ID || ''
]
  .map(id => id.trim())
  .filter((id, idx, arr) => id && arr.indexOf(id) === idx);

const APPS_SCRIPT_URL = process.env.APPS_SCRIPT_URL || 'PASTE_YOUR_DEPLOYED_WEB_APP_URL';
const BOT_API_SECRET = process.env.BOT_API_SECRET || 'your_bot_api_secret_2026_@_5545646!';

// ============================================================================
// SLASH COMMAND DEFINITIONS
// ============================================================================
const commands = [
  new SlashCommandBuilder()
    .setName('verify-visit')
    .setDescription('Verify a field visit report (Dhaka: Marketing Manager | Chattogram: Assistant Manager)')
    .addStringOption(opt =>
      opt.setName('visit_id')
        .setDescription('Visit ID (e.g., VIS-2026-001)')
        .setRequired(true)
    )
    .addStringOption(opt =>
      opt.setName('approver_role')
        .setDescription('Your approval role')
        .setRequired(true)
        .addChoices(
          { name: 'Marketing Manager (Dhaka Branch)', value: 'Marketing Manager' },
          { name: 'Assistant Manager (Chattogram Branch)', value: 'Assistant Manager' }
        )
    )
    .addStringOption(opt =>
      opt.setName('status')
        .setDescription('Verification decision')
        .setRequired(true)
        .addChoices(
          { name: 'Verified', value: 'Verified' },
          { name: 'Rejected / Needs Info', value: 'Rejected / Needs Info' }
        )
    )
    .addStringOption(opt =>
      opt.setName('verified_by')
        .setDescription('Your name (e.g., Rahim)')
        .setRequired(true)
    )
    .addStringOption(opt =>
      opt.setName('notes')
        .setDescription('Verification remarks or notes')
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName('report')
    .setDescription('View live DRT Field Visit & B2B Dashboard summary')
    .addStringOption(opt =>
      opt.setName('branch')
        .setDescription('Filter report by branch (default: All Branches)')
        .setRequired(false)
        .addChoices(
          { name: 'All Branches (Combined)', value: 'ALL' },
          { name: 'Dhaka Branch', value: 'Dhaka Branch' },
          { name: 'Chattogram Branch', value: 'Chattogram Branch' }
        )
    )
].map(cmd => cmd.toJSON());

// ============================================================================
// REGISTER SLASH COMMANDS
// ============================================================================
async function registerCommands(client) {
  const rest = new REST({ version: '10' }).setToken(DISCORD_TOKEN);

  // Use configured GUILD_IDS, or automatically register to every server the bot has joined
  const targetGuilds = GUILD_IDS.length
    ? GUILD_IDS
    : Array.from(client.guilds.cache.keys());

  if (targetGuilds.length > 0) {
    for (const guildId of targetGuilds) {
      try {
        await rest.put(Routes.applicationGuildCommands(CLIENT_ID, guildId), { body: commands });
        console.log(`Registered /verify-visit and /report in server: ${guildId}`);
      } catch (err) {
        console.error(`Failed to register commands in server ${guildId}:`, err.message);
      }
    }
  } else {
    await rest.put(Routes.applicationCommands(CLIENT_ID), { body: commands });
    console.log('Registered /verify-visit and /report globally.');
  }
}

// ============================================================================
// GOOGLE APPS SCRIPT POST HELPER (Handles 302 Redirects Cleanly)
// ============================================================================
async function postToAppsScript(payload) {
  let res = await fetch(APPS_SCRIPT_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload),
    redirect: 'manual'
  });

  if (res.status === 301 || res.status === 302 || res.status === 307 || res.status === 308) {
    const redirectUrl = res.headers.get('location');
    if (redirectUrl) {
      res = await fetch(redirectUrl, { method: 'GET' });
    }
  }

  const rawText = await res.text();
  try {
    return JSON.parse(rawText);
  } catch (parseErr) {
    throw new Error(`Apps Script returned non-JSON response (HTTP ${res.status}). Ensure Web App is deployed as "Anyone".`);
  }
}

// ============================================================================
// DISCORD CLIENT & INTERACTION HANDLER
// ============================================================================
const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once('clientReady', async () => {
  console.log(`Logged in as ${client.user.tag}`);
  try {
    await registerCommands(client);
  } catch (err) {
    console.error('Failed to register slash commands:', err.message);
  }
});

client.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  // 1. /verify-visit command
  if (interaction.commandName === 'verify-visit') {
    await interaction.deferReply({ ephemeral: true });

    const payload = {
      secret: BOT_API_SECRET,
      action: 'verifyVisit',
      visit_id: interaction.options.getString('visit_id'),
      approver_role: interaction.options.getString('approver_role'),
      status: interaction.options.getString('status'),
      verified_by: interaction.options.getString('verified_by'),
      notes: interaction.options.getString('notes') || ''
    };

    try {
      const data = await postToAppsScript(payload);

      if (data.success) {
        await interaction.editReply(
          `✅ Updated **${data.visitId}** (${data.branch}) to **${data.status}** by **${data.verifiedBy}** at ${data.verificationDate}.`
        );
      } else {
        await interaction.editReply(`❌ Verification failed: ${data.error}`);
      }
    } catch (err) {
      await interaction.editReply(`❌ Error connecting to Google Sheets: ${err.message}`);
    }
    return;
  }

  // 2. /report command
  if (interaction.commandName === 'report') {
    await interaction.deferReply();

    const branchFilter = interaction.options.getString('branch') || 'ALL';

    try {
      const data = await postToAppsScript({
        secret: BOT_API_SECRET,
        action: 'getDashboardReport',
        branch: branchFilter
      });

      if (!data.success) {
        await interaction.editReply(`❌ Could not generate report: ${data.error}`);
        return;
      }

      const execLines = (data.topExecutives && data.topExecutives.length)
        ? data.topExecutives
            .map((ex, i) => `${i + 1}. **${ex.name}** (${ex.branch.replace(' Branch', '')}) — ${ex.visits} visits (${ex.verified} verified)`)
            .join('\n')
        : 'No executive submissions yet.';

      const b2bLines = (data.topB2B && data.topB2B.length)
        ? data.topB2B
            .map(l => `• **${l.company}** (${l.id}) — Score **${l.score}/10** • ৳${Number(l.deal).toLocaleString()} [${l.status}]`)
            .join('\n')
        : 'No B2B leads recorded yet.';

      const statusIcon = (s) => {
        const lower = String(s || '').toLowerCase();
        if (lower.includes('green')) return '🟢';
        if (lower.includes('yellow')) return '🟡';
        return '🔴';
      };

      const kpiLines = (data.kpiExecutives && data.kpiExecutives.length)
        ? data.kpiExecutives
            .slice(0, 10)
            .map(e => `${statusIcon(e.dailyStatus)} **${e.name}** (${e.branch.replace(' Branch', '')}) — Today: **${e.todayVisits}/3** | MOUs: **${e.monthMous}/8** | Comm: **৳${Number(e.commissionBdt).toLocaleString()}** | KPI: **${e.kpiScore}**`)
            .join('\n')
        : execLines;

      const teamLines = (data.kpiTeams && data.kpiTeams.length)
        ? data.kpiTeams
            .map(t => `${statusIcon(t.teamStatus)} **${t.team}** — Today: **${t.todayVisits}/5**`)
            .join(' • ')
        : 'No team targets configured.';

      const titleScope = branchFilter === 'ALL' ? 'Combined (Dhaka + Chattogram)' : branchFilter;

      const embed = new EmbedBuilder()
        .setTitle(`📊 DRT Field Visit & KPI Dashboard — ${titleScope}`)
        .setColor(0xd4af37)
        .addFields(
          { name: 'Total Visits', value: `**${data.totalVisits}**`, inline: true },
          { name: 'Verified / Pending', value: `✅ **${data.verified}** | ⏳ **${data.pending}** (${data.verificationRate}%)`, inline: true },
          { name: 'Avg Lead Score', value: `⭐ **${data.avgScore} / 10**`, inline: true },
          { name: 'Dhaka Branch', value: `${data.dhakaVisits} visits (${data.dhakaVerified} verified)`, inline: true },
          { name: 'Chattogram Branch', value: `${data.ctgVisits} visits (${data.ctgVerified} verified)`, inline: true },
          { name: 'B2B Pipeline / Comm', value: `৳${Number(data.totalDealValue).toLocaleString()} • Comm: **৳${Number(data.totalCommissionBdt || 0).toLocaleString()}**`, inline: true },
          { name: '👥 Team Daily Quota (Min 5/day)', value: teamLines, inline: false },
          { name: '🏆 Executive KPI & Commission Leaderboard', value: kpiLines, inline: false },
          { name: '💼 Top Priority B2B Clients', value: b2bLines, inline: false },
          { name: 'Full Interactive Dashboard', value: `[Open Google Sheets Dashboard](${data.sheetUrl})`, inline: false }
        )
        .setFooter({ text: 'Dhiofur Rahman Travels • Live KPI & Commission Report' })
        .setTimestamp();

      await interaction.editReply({ embeds: [embed] });
    } catch (err) {
      await interaction.editReply(`❌ Error fetching dashboard report: ${err.message}`);
    }
  }
});

client.login(DISCORD_TOKEN);

// ============================================================================
// RENDER WEB SERVICE HEALTH CHECK (Binds to process.env.PORT so Render passes port scan)
// ============================================================================
const http = require('http');
const PORT = process.env.PORT || 3000;
http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('DRT Discord Bot is running!');
}).listen(PORT, '0.0.0.0', () => {
  console.log(`Health-check server listening on port ${PORT}`);
});