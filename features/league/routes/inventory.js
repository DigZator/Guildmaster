// The /league routes of the inventory: its buttons, modals, selects and autocomplete. ../manifest.js puts them together in the order
// the old single manifest listed them (the order of the keys decides which prefix route wins).
const { playerRoutes } = require('./rules');
const inventory = require('../inventory/button');

module.exports = {
    buttons: { prefix: { ...playerRoutes(inventory.prefix) } },
    itemTargets: ['league:item'],
};
