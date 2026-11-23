const { roleId } = require('../../shared/auth');
const TLR_MOD_ROLE_IDS = [
    roleId('ADMINS_ROLE_ID'),
    roleId('CLERK_OF_MORTAL_AFFAIRS_ROLE_ID'),
].filter(Boolean);

const TLR_MOD_PING_ROLE_ID = roleId('TLR_MOD_PING_ROLE_ID') || null;

function isTlrMod(member) {
    if (!member || TLR_MOD_ROLE_IDS.length === 0) return false;
    return member.roles?.cache?.some(r => TLR_MOD_ROLE_IDS.includes(r.id)) ?? false;
}

module.exports = { TLR_MOD_PING_ROLE_ID, isTlrMod };
