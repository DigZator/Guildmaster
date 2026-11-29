const { MessageFlags } = require('discord.js');

// Named alias for the ephemeral flag so handdlers don't use the magic number 64
const EPHEMERAL = MessageFlags.Ephemeral;

module.exports = { EPHEMERAL };
