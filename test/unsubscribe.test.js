

'use strict';

const h = require('./_harness');

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const categoryNotifications = require('../lib/categoryNotifications');
const unsubscribe = require('../lib/unsubscribe');
const library = require('../lib/library');
const routes = require('../lib/routes');

beforeEach(() => {
	h.reset();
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

function sigOf(uid, cid) {
	return unsubscribe.getPath(uid, cid).split('/').pop();
}

async function subscribe(uid, cid) {
	await categoryNotifications.subscribe(uid, cid);
}

test('signature: accepts its own links and rejects tampered, other-uid and other-cid ones', () => {
	const sig = sigOf(1, 5);
	assert.equal(unsubscribe.verify('1', '5', sig), true);
	assert.equal(unsubscribe.verify('2', '5', sig), false, 'other uid');
	assert.equal(unsubscribe.verify('1', '6', sig), false, 'other cid');
	const flipped = (sig[0] === 'A' ? 'B' : 'A') + sig.slice(1);
	assert.equal(unsubscribe.verify('1', '5', flipped), false, 'tampered');
	assert.equal(unsubscribe.verify('1', '5', sig.slice(0, -1)), false, 'truncated');
	assert.equal(unsubscribe.verify('1', '5', ''), false, 'empty');
	assert.equal(unsubscribe.verify('1', '5', undefined), false, 'missing');
	assert.equal(unsubscribe.verify('01', '5', sig), false, 'non-canonical uid');
	assert.equal(unsubscribe.verify('1', '5x', sig), false, 'junk cid');

	const original = h.nconf.config.secret;
	h.nconf.config.secret = 'another-secret';
	try {
		assert.equal(unsubscribe.verify('1', '5', sig), false, 'signed with another secret');
	} finally {
		h.nconf.config.secret = original;
	}
});

test('emails carry List-Id, List-Unsubscribe and one-click headers, and a per-user footer link', async () => {
	await subscribe(1, 5);
	await subscribe(2, 5);
	await categoryNotifications.onTopicPost(topic());

	assert.equal(h.sentEmails.length, 2);
	for (const { template, uid, params } of h.sentEmails) {
		assert.equal(template, 'categoryNotifications_topic');
		const url = `https://forum.example/category-notifications/unsubscribe/${uid}/5/${sigOf(uid, 5)}`;
		assert.deepEqual(params.headers, {
			'List-Id': '<cid-5.category-notifications.forum.example>',
			'List-Unsubscribe': `<${url}>`,
			'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
		});
		assert.equal(params.categoryUnsubscribeUrl, url);
	}
	// each recipient gets their own link
	assert.notEqual(h.sentEmails[0].params.categoryUnsubscribeUrl, h.sentEmails[1].params.categoryUnsubscribeUrl);
});

test('reply emails get the same headers for the topic\'s category', async () => {
	h.pluginSettings.replies = 'on';
	await subscribe(1, 6);
	await categoryNotifications.onTopicReply({
		pid: 101,
		uid: 4,
		content: 'reply',
		user: { uid: 4, username: 'author', userslug: 'author' },
		topic: { tid: 10, cid: 6, title: 'Hello', slug: '10/hello' },
	});
	assert.equal(h.sentEmails.length, 1);
	assert.equal(h.sentEmails[0].template, 'categoryNotifications_post');
	assert.equal(h.sentEmails[0].params.headers['List-Id'], '<cid-6.category-notifications.forum.example>');
});

test('the email setting is on by default; off stops the plugin\'s emails only for that user', async () => {
	await subscribe(1, 5);
	await subscribe(2, 5);
	await subscribe(3, 5);
	await h.user.setSetting(2, unsubscribe.SETTING, 0);
	await h.user.setSetting(3, unsubscribe.SETTING, '1');
	await categoryNotifications.onTopicPost(topic());
	assert.deepEqual(h.sentEmails.map(e => String(e.uid)).sort(), ['1', '3']);
});

test('the email setting does not touch in-forum notifications', async () => {
	h.pluginSettings.type = 'notification';
	const notifications = nodebb.require('./src/notifications');
	const pushed = [];
	const originalPush = notifications.push;
	notifications.push = (n, uids) => pushed.push(...uids);
	try {
		await subscribe(1, 5);
		await h.user.setSetting(1, unsubscribe.SETTING, 0);
		await categoryNotifications.onTopicPost(topic());
	} finally {
		notifications.push = originalPush;
	}
	assert.deepEqual(pushed.map(String), ['1']);
	assert.equal(h.sentEmails.length, 0);
});

test('one-click POST unsubscribes from that category only, and is idempotent', async () => {
	await subscribe(1, 5);
	await subscribe(1, 6);
	const req = { params: { uid: '1', cid: '5', sig: sigOf(1, 5) }, body: { 'List-Unsubscribe': 'One-Click' } };

	let res = h.fakeRes();
	await unsubscribe.post(req, res);
	assert.equal(res.statusCode, 200);
	assert.equal(await categoryNotifications.isSubscribed(1, 5), false);
	assert.equal(await categoryNotifications.isSubscribed(1, 6), true, 'other category untouched');
	assert.equal(await h.db.getObjectField('user:1:settings', unsubscribe.SETTING), null, 'global setting untouched');

	res = h.fakeRes();
	await unsubscribe.post(req, res);
	assert.equal(res.statusCode, 200, 'second time still succeeds');
	assert.equal(await categoryNotifications.isSubscribed(1, 5), false);

	// and no more emails from that category
	await categoryNotifications.onTopicPost(topic(5));
	assert.equal(h.sentEmails.length, 0);
});

test('one-click ignores scope=all: a mail provider\'s request only ever covers its own list', async () => {
	await subscribe(1, 5);
	const res = h.fakeRes();
	await unsubscribe.post({ params: { uid: '1', cid: '5', sig: sigOf(1, 5) }, body: { 'List-Unsubscribe': 'One-Click', scope: 'all' } }, res);
	assert.equal(res.statusCode, 200);
	assert.equal(await h.db.getObjectField('user:1:settings', unsubscribe.SETTING), null);
});

test('POST with a bad signature changes nothing', async () => {
	await subscribe(1, 5);
	await subscribe(2, 5);
	for (const params of [
		{ uid: '1', cid: '5', sig: `${sigOf(1, 5).slice(0, -1)}A` },
		{ uid: '2', cid: '5', sig: sigOf(1, 5) },
		{ uid: '1', cid: '6', sig: sigOf(1, 5) },
	]) {
		const res = h.fakeRes();
		await unsubscribe.post({ params, body: { 'List-Unsubscribe': 'One-Click' } }, res);
		assert.equal(res.statusCode, 403);
	}
	assert.equal(await categoryNotifications.isSubscribed(1, 5), true);
	assert.equal(await categoryNotifications.isSubscribed(2, 5), true);
});

test('POST for a user that does not exist is a 404', async () => {
	const res = h.fakeRes();
	await unsubscribe.post({ params: { uid: '99', cid: '5', sig: sigOf(99, 5) }, body: {} }, res);
	assert.equal(res.statusCode, 404);
});

test('the confirmation form: scope=category and scope=all, then a redirect back to the page', async () => {
	await subscribe(1, 5);
	await subscribe(1, 6);
	const params = { uid: '1', cid: '5', sig: sigOf(1, 5) };

	let res = h.fakeRes();
	await unsubscribe.post({ params, body: { scope: 'category' } }, res);
	assert.equal(res.statusCode, 303);
	assert.equal(res.redirected, `${unsubscribe.getPath(1, 5)}?done=category`);
	assert.equal(await categoryNotifications.isSubscribed(1, 5), false);

	res = h.fakeRes();
	await unsubscribe.post({ params, body: { scope: 'all' } }, res);
	assert.equal(res.statusCode, 303);
	assert.equal(res.redirected, `${unsubscribe.getPath(1, 5)}?done=all`);
	assert.equal(String(await h.db.getObjectField('user:1:settings', unsubscribe.SETTING)), '0');
	assert.equal(await categoryNotifications.isSubscribed(1, 6), true, 'stop-all keeps the subscriptions');

	await categoryNotifications.onTopicPost(topic(6));
	assert.equal(h.sentEmails.length, 0, 'no emails from the other category either');
});

test('GET only shows the page and changes nothing', async () => {
	await subscribe(1, 5);
	let res = h.fakeRes();
	await unsubscribe.getPage({ params: { uid: '1', cid: '5', sig: sigOf(1, 5) }, query: {} }, res);
	assert.equal(res.statusCode, 200);
	assert.equal(res.rendered.template, 'category-notifications/unsubscribe');
	assert.equal(res.rendered.data.invalid, false);
	assert.equal(res.rendered.data.categoryName, 'News');
	assert.equal(res.rendered.data.subscribed, true);
	assert.equal(res.rendered.data.emailsOn, true);
	assert.equal(res.rendered.data.actionUrl, unsubscribe.getPath(1, 5));
	assert.equal(await categoryNotifications.isSubscribed(1, 5), true);

	res = h.fakeRes();
	await unsubscribe.getPage({ params: { uid: '2', cid: '5', sig: sigOf(1, 5) }, query: {} }, res);
	assert.equal(res.statusCode, 403);
	assert.equal(res.rendered.data.invalid, true);
	assert.equal(res.rendered.data.categoryName, undefined, 'nothing leaks on a bad link');

	res = h.fakeRes();
	await unsubscribe.getPage({ params: { uid: '1', cid: '5', sig: sigOf(1, 5) }, query: { done: '<script>' } }, res);
	assert.equal(res.rendered.data.doneCategory, false);
	assert.equal(res.rendered.data.doneAll, false);
});

test('routes: a page route for GET and a bare POST route on the same path', () => {
	const posts = [];
	routes.init({ router: { post: (path, fn) => posts.push({ path, fn }) } });
	const page = h.routeHelpers.pageRoutes.find(r => r.path.startsWith(unsubscribe.PATH));
	assert.equal(page.path, '/category-notifications/unsubscribe/:uid/:cid/:sig');
	assert.equal(posts.length, 1);
	assert.equal(posts[0].path, page.path);
});

test('account settings: the switch shows the saved value, defaults to on, and saves 0/1', async () => {
	let data = await library.addUserSetting({ settings: { userLang: 'he' }, customSettings: [], uid: 1 });
	assert.equal(data.customSettings.length, 1);
	assert.match(data.customSettings[0].content, /data-property="categoryNotificationsEmail" checked/);

	data = await library.addUserSetting({ settings: { categoryNotificationsEmail: '0' }, customSettings: [], uid: 1 });
	assert.doesNotMatch(data.customSettings[0].content, /checked/);

	h.pluginSettings.type = 'notification';
	data = await library.addUserSetting({ settings: {}, customSettings: [], uid: 1 });
	assert.equal(data.customSettings.length, 0, 'hidden when the plugin sends no emails');

	let saved = await library.saveUserSetting({ uid: 1, settings: {}, data: { categoryNotificationsEmail: 0 } });
	assert.equal(saved.settings.categoryNotificationsEmail, 0);
	saved = await library.saveUserSetting({ uid: 1, settings: {}, data: { categoryNotificationsEmail: 1 } });
	assert.equal(saved.settings.categoryNotificationsEmail, 1);
	saved = await library.saveUserSetting({ uid: 1, settings: {}, data: {} });
	assert.equal(Object.hasOwn(saved.settings, 'categoryNotificationsEmail'), false, 'left alone when not sent');
});
