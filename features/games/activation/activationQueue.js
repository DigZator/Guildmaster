const { statePath } = require('../../../shared/data-access/paths');
const { createJsonStore } = require('../../../shared/data-access/jsonStore');
const { DEFAULT_REGISTRATION_LINK } = require('../registrationConstants');

const DEFAULT_QUEUE = {
    reminderTime: "19:00",
    activationTime: "21:00",
    reminderEnabled: true,
    autoSchedule: false,
    queue: [],
    flaggedUids: [],
    lastActivationRun: [],
    lastRunDate: null,
    runningDate: null,     // set while an activation run is in progress
    lastReminderDate: null
};

const store = createJsonStore(statePath('activationQueue.json'), DEFAULT_QUEUE);

function getQueue() {
    return store.load();
}

function writeQueue(data) {
    store.save(data);
}

function addToQueue(game, userId) {
    if (game.registrationLink !== DEFAULT_REGISTRATION_LINK) return 'custom_form';
    const data = getQueue();
    if (data.queue.find(g => g.uid === game.uid)) return false;
    data.queue.push({
        uid: game.uid,
        title: game.title,
        addedAt: Math.floor(Date.now() / 1000),
        addedBy: userId
    });
    writeQueue(data);
    return true;
}

function removeFromQueue(uid) {
    const data = getQueue();
    const before = data.queue.length;
    data.queue = data.queue.filter(g => g.uid !== uid);
    writeQueue(data);
    return data.queue.length < before;
}

function getLastRunDate() {
    return getQueue().lastRunDate;
}

function claimRunForDate(dateStr) {
    const data = getQueue();
    if (data.lastRunDate === dateStr) return false;
    data.lastRunDate = dateStr;
    data.runningDate = dateStr;
    writeQueue(data);
    return true;
}

function releaseRunForDate(dateStr, previousDate = null) {
    const data = getQueue();
    if (data.lastRunDate !== dateStr) return;
    data.lastRunDate = previousDate;
    data.runningDate = null;
    writeQueue(data);
}

function finishRun() {
    const data = getQueue();
    if (!data.runningDate) return;
    data.runningDate = null;
    writeQueue(data);
}

function claimReminderForDate(dateStr) {
    const data = getQueue();
    if (data.lastReminderDate === dateStr) return false;
    data.lastReminderDate = dateStr;
    writeQueue(data);
    return true;
}

function completeQueueEntries(doneUids, activatedUids = doneUids) {
    const data = getQueue();
    const done = new Set(doneUids);
    data.queue = data.queue.filter(g => !done.has(g.uid));
    data.lastActivationRun = activatedUids;
    writeQueue(data);
}

function addFlaggedUid(uid) {
    const data = getQueue();
    if (!data.flaggedUids.includes(uid)) {
        data.flaggedUids.push(uid);
        writeQueue(data);
    }
}

function isFlagged(uid) {
    return getQueue().flaggedUids.includes(uid);
}

function setReminderTime(time) {
    const data = getQueue();
    data.reminderTime = time;
    writeQueue(data);
}

function setActivationTime(time) {
    const data = getQueue();
    data.activationTime = time;
    writeQueue(data);
}

function toggleReminder() {
    const data = getQueue();
    data.reminderEnabled = !data.reminderEnabled;
    writeQueue(data);
    return data.reminderEnabled;
}

function toggleAutoSchedule() {
    const data = getQueue();
    data.autoSchedule = !data.autoSchedule;
    writeQueue(data);
    return data.autoSchedule;
}

module.exports = {
    getQueue,
    addToQueue,
    removeFromQueue,
    getLastRunDate,
    claimRunForDate,
    releaseRunForDate,
    finishRun,
    claimReminderForDate,
    completeQueueEntries,
    addFlaggedUid,
    isFlagged,
    setReminderTime,
    setActivationTime,
    toggleReminder,
    toggleAutoSchedule
};
