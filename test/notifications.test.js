'use strict';

// The plugin's in-forum notifications: a type each (so that the forum's settings and the app's channels know them),
// the category, nids of their own, and no second notification for what core already sends.

const h = require('./_harness');

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const categoryNotifications = require('../lib/categoryNotifications');
const library = require('../lib/library');

let pushed;

beforeEach(() => {
	h.reset();
	h.pluginSettings.type = 'notification';
	pushed = [];
	nodebb.require('./src/notifications').push = (n, uids) => pushed.push({ n, uids: uids.map(String) });
});

function topic(cid = 5, authorUid = 4) {
	return {
		tid: 10,
		cid,
		uid: authorUid,
		title: 'Hello',
		slug: '10/hello',
		user: { uid: authorUid, username: 'author', userslug: 'author', picture: '' },
		category: { name: h.categories.names[cid], slug: `${cid}/slug` },
		mainPost: { pid: 100, content: '<p>body</p>' },
	};
}

function reply(cid = 5, authorUid = 4) {
	return { pid: 200, uid: authorUid, content: '<p>re</p>', user: { uid: authorUid, username: 'author', userslug: 'author' }, topic: { tid: 10, cid, title: 'Hello', slug: '10/hello' } };
}

test('a new topic: core\'s "new topic in category" type, the category, a nid of its own', async () => {
	await categoryNotifications.subscribe(1, 5);
	await categoryNotifications.onTopicPost(topic());
	assert.equal(pushed.length, 1);
	const { n, uids } = pushed[0];
	assert.equal(n.type, 'new-topic-in-category');
	assert.equal(n.cid, 5);
	assert.equal(n.tid, 10);
	assert.equal(n.nid, 'categorynotif:topic:10', 'not core\'s tid:<tid>:uid:<uid> of "a user you follow"');
	assert.deepEqual(uids, ['1']);
});

test('a reply: its own type, the category, a nid of its own', async () => {
	h.pluginSettings.replies = 'on';
	await categoryNotifications.subscribe(1, 5);
	await categoryNotifications.onTopicReply(reply());
	const { n } = pushed[0];
	assert.equal(n.type, 'new-reply-in-category');
	assert.equal(n.cid, 5);
	assert.equal(n.nid, 'categorynotif:post:200');
});

test('no second notification: a category\'s watchers get core\'s, a topic\'s followers core\'s reply', async () => {
	h.pluginSettings.replies = 'on';
	await categoryNotifications.subscribe(1, 5);
	await categoryNotifications.subscribe(2, 5);
	h.categories.watching.set('5', new Set(['2']));
	h.topics.followers.set('10', ['1']);
	await categoryNotifications.onTopicPost(topic());
	assert.deepEqual(pushed[0].uids, ['1'], 'user 2 watches the category in core');
	await categoryNotifications.onTopicReply(reply());
	assert.deepEqual(pushed[1].uids, ['2'], 'user 1 follows the topic in core');
});

test('the reply type\'s setting; until saved, the user\'s "new reply" setting applies', async () => {
	h.pluginSettings.replies = 'on';
	await categoryNotifications.subscribe(1, 5);
	await categoryNotifications.subscribe(2, 5);
	await categoryNotifications.subscribe(3, 5);
	await h.user.setSetting(1, 'notificationType_new-reply', 'none');
	await h.user.setSetting(2, 'notificationType_new-reply', 'none');
	await h.user.setSetting(2, 'notificationType_new-reply-in-category', 'notification');
	await h.user.setSetting(3, 'notificationType_new-reply-in-category', 'email');
	await categoryNotifications.onTopicReply(reply());
	assert.deepEqual(pushed[0].uids, ['2']);
});

test('filter:user.notificationTypes: the reply type has a settings row', async () => {
	const out = await library.addNotificationType({ types: ['notificationType_new-reply'.replace('notificationType_', '')] });
	assert.ok(out.types.includes('new-reply-in-category'));
	const again = await library.addNotificationType(out);
	assert.equal(again.types.filter(t => t === 'new-reply-in-category').length, 1);
});
