// ─── Help data ───

// /help text of the archive feature.
module.exports = {
  // helpData.js spreads `admin` into its admin group, in this position.
  admin: { // Entries shown only in the admin section of /help
    archive: { // Key for this feature's group
      label: 'Archiving', // Group heading shown in /help
      description: 'Lock and move channels/categories out of active use. Requires the Admin role.', // Summary under the heading
      commands: [ // One entry per slash command, shown in this order
        {
          name: '/archive <target>', // Usage string shown to the reader
          description: 'Lock a channel or category read-only and move it into the configured archive category. Works on text, voice, stage, announcement, and forum channels, as well as whole categories.',
        },
        {
          name: '/archive-config <category>',
          description: 'Set which category `/archive` moves archived channels into. Run this once before using `/archive`.',
        },
      ],
    },
  },
};