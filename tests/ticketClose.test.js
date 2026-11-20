// Plan item 13: /ticket close is open to anyone standing in the ticket's own channel.
// The route snapshot cannot show this (its fake channel has no ticket), so this test drives the real handlers with a
// stubbed ticket store and close flow. Nothing reaches Discord or the disk.
require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const { testEnv } = require('./helpers/env');
const ticketStore = require('../features/tickets/store');
const ticketFlow = require('../features/tickets/flow');
const ticketCommand = require('../features/tickets/command');
const ticketButtons = require('../features/tickets/buttons');
const { encodeId } = require('../features/tickets/ticketId');

const TICKET_CHANNEL = '500000000000000001';
const ELSEWHERE = '500000000000000002';
const RAISER = 'U-raiser';
const makeTicket = (status = 'open') => ({ id: 'T-1', type: 'no-such-type', status, raiserId: RAISER, channelId: TICKET_CHANNEL });

// The people who can stand in a ticket channel: nobody special, someone with the Admins role, the raiser.
const PEOPLE = {
    'a member who is neither staff nor the raiser': { userId: 'U-other', roles: [] },
    'an admin': { userId: 'U-admin', roles: [testEnv.ADMINS_ROLE_ID] },
    'the raiser': { userId: RAISER, roles: [] },
};

function fakeInteraction({ userId, roles }, { channelId = TICKET_CHANNEL, sub = 'close', reason = null, feedback = null, customId } = {}) {
    const calls = { reply: [], editReply: [], deferReply: 0, showModal: 0 };
    return {
        calls,
        user: { id: userId },
        member: { roles: { cache: { has: id => roles.includes(id), some: fn => roles.some(id => fn({ id })) } } },
        channelId,
        channel: { id: channelId },
        guild: { id: testEnv.GUILD_ID },
        customId,
        options: {
            getSubcommandGroup: () => null,
            getSubcommand: () => sub,
            getString: (name) => (name === 'reason' ? reason : name === 'feedback' ? feedback : null),
        },
        fields: { getTextInputValue: (name) => (name === 'reason' ? 'because' : '') },
        reply: async (p) => { calls.reply.push(p); },
        editReply: async (p) => { calls.editReply.push(p); },
        deferReply: async () => { calls.deferReply += 1; },
        showModal: async () => { calls.showModal += 1; },
    };
}

// Replace the store and the close flow for one test, then put them back.
async function withStubs(ticket, fn) {
    const real = {
        byChannel: ticketStore.getTicketByChannelId, byId: ticketStore.getTicketById,
        finalize: ticketFlow.finalizeClose, prompt: ticketFlow.promptCloseFeedbackModal, confirm: ticketFlow.promptCloseConfirm,
    };
    const log = { finalized: [], modals: 0, confirms: 0 };
    ticketStore.getTicketByChannelId = (id) => (id === ticket.channelId ? ticket : null);
    ticketStore.getTicketById = (id) => (id === ticket.id ? ticket : null);
    ticketFlow.finalizeClose = async (interaction, t, details) => { log.finalized.push({ by: interaction.user.id, ...details }); return { ok: true, ticket: t, warnings: [] }; };
    ticketFlow.promptCloseFeedbackModal = async (interaction) => { log.modals += 1; await interaction.showModal({}); };
    ticketFlow.promptCloseConfirm = async () => { log.confirms += 1; };
    try { return await fn(log); } finally {
        ticketStore.getTicketByChannelId = real.byChannel; ticketStore.getTicketById = real.byId;
        ticketFlow.finalizeClose = real.finalize; ticketFlow.promptCloseFeedbackModal = real.prompt; ticketFlow.promptCloseConfirm = real.confirm;
    }
}

const textOf = (p) => String(p?.content ?? '');

test('/ticket close in the ticket channel closes the ticket for anyone standing there', async () => {
    await withStubs(makeTicket(), async (log) => {
        for (const [who, person] of Object.entries(PEOPLE)) {
            const i = fakeInteraction(person, { reason: 'done', feedback: 'thanks' });
            await ticketCommand(i);
            assert.deepEqual(i.calls.reply, [], `${who}: no refusal`);
            assert.match(textOf(i.calls.editReply.at(-1)), /Ticket closed/, who);
        }
        assert.deepEqual(log.finalized.map(f => f.by), ['U-other', 'U-admin', RAISER]);
    });
});

test('/ticket close without a reason opens the feedback modal for anyone in the ticket channel', async () => {
    await withStubs(makeTicket(), async (log) => {
        for (const [who, person] of Object.entries(PEOPLE)) {
            const i = fakeInteraction(person);
            await ticketCommand(i);
            assert.equal(i.calls.showModal, 1, who);
            assert.deepEqual(i.calls.reply, [], who);
        }
        assert.equal(log.modals, 3);
        assert.deepEqual(log.finalized, []);
    });
});

test('submitting that modal from the ticket channel closes the ticket, whoever submits it', async () => {
    await withStubs(makeTicket(), async (log) => {
        for (const [who, person] of Object.entries(PEOPLE)) {
            const i = fakeInteraction(person, { customId: encodeId('T-1', 'closeFeedbackModal') });
            await ticketButtons.handleTicketModal(i);
            assert.deepEqual(i.calls.reply, [], `${who}: no refusal`);
            assert.match(textOf(i.calls.editReply.at(-1)), /Ticket closed/, who);
        }
        assert.equal(log.finalized.length, 3);
    });
});

test('a modal submitted from another channel is refused unless the person is staff or the raiser (as before)', async () => {
    await withStubs(makeTicket(), async (log) => {
        const other = fakeInteraction(PEOPLE['a member who is neither staff nor the raiser'], { channelId: ELSEWHERE, customId: encodeId('T-1', 'closeFeedbackModal') });
        await ticketButtons.handleTicketModal(other);
        assert.match(textOf(other.calls.reply[0]), /permission to do that on this ticket/);
        assert.deepEqual(log.finalized, []);
        for (const who of ['an admin', 'the raiser']) {
            const i = fakeInteraction(PEOPLE[who], { channelId: ELSEWHERE, customId: encodeId('T-1', 'closeFeedbackModal') });
            await ticketButtons.handleTicketModal(i);
            assert.deepEqual(i.calls.reply, [], who);
        }
        assert.equal(log.finalized.length, 2);
    });
});

test('/ticket close outside a ticket channel still says so, for everyone', async () => {
    await withStubs(makeTicket(), async (log) => {
        for (const [who, person] of Object.entries(PEOPLE)) {
            const i = fakeInteraction(person, { channelId: ELSEWHERE, reason: 'done' });
            await ticketCommand(i);
            assert.match(textOf(i.calls.reply[0]), /only works inside a ticket channel/, who);
        }
        assert.deepEqual(log.finalized, []);
    });
});

test('/ticket close on a ticket that is not open still refuses, for everyone', async () => {
    await withStubs(makeTicket('closed'), async (log) => {
        for (const [who, person] of Object.entries(PEOPLE)) {
            const i = fakeInteraction(person, { reason: 'done' });
            await ticketCommand(i);
            assert.match(textOf(i.calls.reply[0]), /can only be closed while it's open/, who);
        }
        assert.deepEqual(log.finalized, []);
    });
});

test('what does not change: the Close button is still for staff and the raiser only', async () => {
    await withStubs(makeTicket(), async (log) => {
        const asButton = (person) => fakeInteraction(person, { customId: encodeId('T-1', 'close') });
        const other = asButton(PEOPLE['a member who is neither staff nor the raiser']);
        await ticketButtons.prefix['ticket:'](other);
        assert.match(textOf(other.calls.reply[0]), /permission to do that on this ticket/);
        for (const who of ['an admin', 'the raiser']) {
            const i = asButton(PEOPLE[who]);
            await ticketButtons.prefix['ticket:'](i);
            assert.deepEqual(i.calls.reply, [], who);
        }
        assert.equal(log.confirms, 2);
    });
});
