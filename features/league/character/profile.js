const { EmbedBuilder } = require('discord.js');
const { getActiveCharacter, updateCharacterArt, updatePageProperty } = require('../notion');
const { buildLeagueCreateModal } = require('./createModal');
const { LEAGUE_ADMIN_CHANNEL_ID, LEAGUE_ART_ARCHIVE_THREAD_ID, LEAGUE_PROFILES_FORUM_ID } = require('../../../data/channels');
const { EPHEMERAL } = require('../../../shared/utilities/ephemeral');

const MAX_IMAGE_SIZE = 8 * 1024 * 1024; // 8MB

// ─── /league create ──────────────────────────────────────────────────────────
async function handleCreate(interaction) {
	  const forumId = LEAGUE_PROFILES_FORUM_ID;

	  const channel = interaction.channel;
	  const isThread = channel?.isThread?.();
	  const parentId = channel?.parentId;

	  if (!isThread || parentId !== forumId) {
		    return interaction.reply({
			      content:
			        	'You need to run `/league create` inside your character profile thread in the **#character-profiles** forum.',
			      flags: EPHEMERAL,
		    });
	  }

	  let existingCharacter;
	  try {
	    	existingCharacter = await getActiveCharacter(interaction.user.id);
	  } catch (err) {
		    console.error('[league create] Notion error during pre-check:', err);
		    return interaction.reply({
			      content: 'Could not reach the database right now. Please try again in a moment.',
			      flags: EPHEMERAL,
		    });
	  }

	  if (existingCharacter) {
	  	const name = existingCharacter.properties['Character Name']?.title?.[0]?.plain_text ?? 'your character';
	  	return interaction.reply({
	      			content: `You already have an active character: **${name}**. You can only register a new character after your current one is retired or deceased.`,
	      			flags: EPHEMERAL,
	    });
	  }

	  const modal = buildLeagueCreateModal();
	  return interaction.showModal(modal);
}

// ─── /league profile ─────────────────────────────────────────────────────────

async function showProfile(interaction) {
	const targetUser = interaction.options.getUser('user') ?? interaction.user;
	const isOwnProfile = targetUser.id === interaction.user.id;
	
	// The profile is public; the two "not available" answers are only for the person asking
	await interaction.deferReply();
	const privately = async (content) => {
		await interaction.deleteReply();
		return interaction.followUp({ content, flags: EPHEMERAL });
	};

	let existingCharacter;
	try {
		existingCharacter = await getActiveCharacter(targetUser.id);
	} catch (err) {
		console.error('[league profile] Notion error during pre-check:', err);
		return privately('Could not reach the database right now. Please try again in a moment.');
	}

	if (!existingCharacter) {
		return privately(isOwnProfile
			? `You do not have an active character. If you wish to create one, make a thread in **#character-profiles** and use the \`/league create\` command.`
			: `**${targetUser.displayName}** does not have an active character.`);
	}

	const p = existingCharacter.properties;
	const characterName = p['Character Name']?.title?.[0]?.plain_text ?? 'Unknown';
	const classLevels   = p['Class']?.rich_text?.[0]?.plain_text ?? 'Unknown';
	const level         = p['Level']?.number ?? 1;
	const username      = p['Username']?.rich_text?.[0]?.plain_text ?? 'Unknown';
	const forumThreadId = p['Forum Thread Id']?.rich_text?.[0]?.plain_text ?? null;
	const charArtURL    = p['CharArtURL']?.url ?? null;
	
	const profileEmbed = new EmbedBuilder()
		.setColor(0xfee75c)
		.setTitle(characterName)
		.addFields(
			{ name: 'Class',   value: classLevels,              inline: true },
			{ name: 'Level',   value: String(level),            inline: true },
			{ name: 'Player',  value: `<@${targetUser.id}>	(${username})`, inline: true },
			{ name: 'Thread',  value: forumThreadId ? `<#${forumThreadId}>` : 'N/A', inline: true },
		)
		.setTimestamp();

	if (charArtURL) profileEmbed.setThumbnail(charArtURL);

	return interaction.editReply({ embeds: [profileEmbed] });
}

// ─── /league setart ─────────────────────────────────────────────────────────

async function setCharacterArt(interaction, client) {
    const channel  = interaction.channel;
    const isThread = channel?.isThread?.();
    const parentId = channel?.parentId;

    if (!isThread || parentId !== LEAGUE_PROFILES_FORUM_ID) {
        return interaction.reply({
            content: 'You need to run `/league setart` inside your character profile thread in the **#characters** forum.',
            flags: EPHEMERAL,
        });
    }

    await interaction.deferReply({ flags: EPHEMERAL });

    const attachment = interaction.options.getAttachment('image');

    if (!attachment.contentType?.startsWith('image/')) {
        return interaction.editReply({ content: '❌ That file doesn\'t look like an image. Please upload a PNG, JPG, or GIF.' });
    }

    if (attachment.size > MAX_IMAGE_SIZE) {
        return interaction.editReply({ content: `❌ Image is too large. Maximum size is 8MB.` });
    }

    let character;
    try {
        character = await getActiveCharacter(interaction.user.id);
    } catch (err) {
        console.error('[setart] Notion error fetching character:', err);
        return interaction.editReply({ content: '❌ Could not reach the database. Please try again.' });
    }

    if (!character) {
        return interaction.editReply({
            content: 'You do not have an active character. Use `/league create` to register one.',
        });
    }

    const characterName = character.properties['Character Name']?.title?.[0]?.plain_text ?? 'Unknown';

    // Re-host image in archive thread
    let permanentUrl;
    try {
        const archiveThread = await client.channels.fetch(LEAGUE_ART_ARCHIVE_THREAD_ID);
        const archiveMsg = await archiveThread.send({
            content: `**${characterName}** — \`<@${interaction.user.id}>\``,
            files: [{ attachment: attachment.url, name: attachment.name }],
        });
        permanentUrl = archiveMsg.attachments.first()?.url;
        if (!permanentUrl) throw new Error('No URL returned from archive message');
    } catch (err) {
        console.error('[setart] Failed to archive image:', err);
        return interaction.editReply({ content: '❌ Failed to store your image. Please try again.' });
    }

    try {
        await updateCharacterArt(character.id, permanentUrl);
    } catch (err) {
        console.error('[setart] Notion error updating art:', err);
        return interaction.editReply({ content: '❌ Failed to save your art. Please try again.' });
    }

    return interaction.editReply({
        embeds: [
            new EmbedBuilder()
                .setColor(0x57f287)
                .setTitle('✅ Character Art Updated')
                .setDescription([
                    `**${characterName}'s** profile art has been saved.`,
                    '',
                    '🎨 **Reminder:** AI-generated artwork is not permitted.',
                ].join('\n'))
                .setThumbnail(permanentUrl),
        ],
    });
}

// ─── /league edit ─────────────────────────────────────────────────────────

async function editCharacter(interaction) {
    const name          = interaction.options.getString('name');
    const classLevels   = interaction.options.getString('class');
    const species       = interaction.options.getString('species');
    const background    = interaction.options.getString('background');
    const charSheetLink = interaction.options.getString('charsheet');

    if (!name && !classLevels && !species && !background && !charSheetLink) {
        return interaction.reply({
            content: 'Please provide at least one field to update.',
            flags: EPHEMERAL,
        });
    }

    await interaction.deferReply({ flags: EPHEMERAL });

    let character;
    try {
        character = await getActiveCharacter(interaction.user.id);
    } catch (err) {
        console.error('[edit] Notion error fetching character:', err);
        return interaction.editReply({ content: 'Could not reach the database. Please try again.' });
    }

    if (!character) {
        return interaction.editReply({
            content: 'You do not have an active character. Use `/league create` to register one.',
        });
    }
    
    const updates = {};
    if (name)          updates['Character Name'] = { title: [{ text: { content: name } }] };
    if (classLevels)   updates['Class']          = { rich_text: [{ text: { content: classLevels } }] };
    if (species)       updates['Species']        = { rich_text: [{ text: { content: species } }] };
    if (background)    updates['Background']     = { rich_text: [{ text: { content: background } }] };
    if (charSheetLink) updates['CharSheetLink']  = { url: charSheetLink };

    try {
        await updatePageProperty(character.id, updates);
    } catch (err) {
        console.error('[edit] Notion error updating character:', err);
        return interaction.editReply({ content: 'Failed to save your changes. Please try again.' });
    }

    const p = character.properties;
    const characterName = name ?? p['Character Name']?.title?.[0]?.plain_text ?? 'Unknown';

    const changeLines = [
        name          && `**Name:** ${p['Character Name']?.title?.[0]?.plain_text ?? '—'} → ${name}`,
        classLevels   && `**Class:** ${p['Class']?.rich_text?.[0]?.plain_text ?? '—'} → ${classLevels}`,
        species       && `**Species:** ${p['Species']?.rich_text?.[0]?.plain_text ?? '—'} → ${species}`,
        background    && `**Background:** ${p['Background']?.rich_text?.[0]?.plain_text ?? '—'} → ${background}`,
        charSheetLink && `**Sheet Link:** ${charSheetLink}`,
    ].filter(Boolean);

    const adminChannelId = LEAGUE_ADMIN_CHANNEL_ID;
    const adminChannel   = interaction.guild.channels.cache.get(adminChannelId);
    if (adminChannel) {
        await adminChannel.send({
            embeds: [
                new EmbedBuilder()
                    .setColor(0xffa500)
                    .setTitle('📝 Character Edit Log')
                    .setDescription(changeLines.join('\n'))
                    .addFields(
                        { name: 'Character', value: characterName,               inline: true },
                        { name: 'Player',    value: `<@${interaction.user.id}>`, inline: true },
                    )
                    .setTimestamp(),
            ],
        });
    } else {
        console.warn('[edit] Admin log channel not found — LEAGUE_ADMIN_CHANNEL_ID may not be set.');
    }

    return interaction.editReply({
        embeds: [
            new EmbedBuilder()
                .setColor(0x57f287)
                .setTitle('✅ Character Updated')
                .setDescription(changeLines.join('\n'))
                .setTimestamp(),
        ],
    });
}

module.exports = {
    handleCreate,
    showProfile,
    setCharacterArt,
    editCharacter,
};
