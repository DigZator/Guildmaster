// The /league routes of the dashboard: its buttons, modals, selects and autocomplete. ../manifest.js puts them together in the order
// the old single manifest listed them (the order of the keys decides which prefix route wins).
const { playerRoute, playerRoutes } = require('./rules');
const leagueDashboard = require('../dashboard/dashboard');

module.exports = {
    buttons: { exact: { ...playerRoutes(leagueDashboard.exact) } },
    modals: {
        prefix: { 'leagueDashEditModal:': playerRoute((i) => require('../dashboard/editModal')(i)) },
    },
    selects: {
        exact: { leagueDashSwitchSelect: playerRoute((i) => require('../dashboard/switchSelect')(i)) },
    },
};
