

'use strict';

const crypto = require('crypto');

const nconf = nodebb.require('nconf');
const winston = nodebb.require('winston');
const db = nodebb.require('./src/database');
const user = nodebb.require('./src/user');
const categories = nodebb.require('./src/categories');

const categoryNotifications = require('./categoryNotifications');

const unsubscribe = module.exports;

// Signed links let a recipient stop the emails straight from the message, without logging in.
// A link names one user and one category; the signature is the only proof needed, so it never
// expires (links in old emails keep working) and only ever turns things off.
unsubscribe.PATH = '/category-notifications/unsubscribe';

function sign(uid, cid) {
	return crypto.createHmac('sha256', String(nconf.get('secret')))
		.update(`category-notifications:unsubscribe:${uid}:${cid}`)
		.digest('base64url');
}

function isId(value) {
	return /^[1-9]\d{0,15}$/.test(String(value));
}

unsubscribe.verify = function (uid, cid, sig) {
	if (!isId(uid) || !isId(cid) || typeof sig !== 'string' || !nconf.get('secret')) {
		return false;
	}
	const expected = Buffer.from(sign(uid, cid));
	const given = Buffer.from(sig);
	return expected.length === given.length && crypto.timingSafeEqual(expected, given);
};

unsubscribe.getPath = function (uid, cid) {
	return `${unsubscribe.PATH}/${uid}/${cid}/${sign(uid, cid)}`;
};

unsubscribe.getUrl = function (uid, cid) {
	return nconf.get('url') + unsubscribe.getPath(uid, cid);
};

function getHostname() {
	return new URL(nconf.get('url')).hostname;
}

// Per RFC 2369 / 2919 / 8058: mail clients show their own "Unsubscribe" button for these,
// and the List-Id gives filters (Gmail's list: operator) something stable to match.
unsubscribe.getHeaders = function (uid, cid) {
	return {
		'List-Id': `<cid-${cid}.category-notifications.${getHostname()}>`,
		'List-Unsubscribe': `<${unsubscribe.getUrl(uid, cid)}>`,
		'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
	};
};

// User setting (account settings page): "0" turns off every email this plugin sends.
// Missing means on, so subscribers keep getting what they got before the setting existed.
unsubscribe.SETTING = 'categoryNotificationsEmail';

unsubscribe.isOff = value => value === 0 || value === '0' || value === false || value === 'false';

unsubscribe.filterEmailEnabled = async function (uids) {
	if (!uids.length) {
		return uids;
	}
	const settings = await db.getObjectsFields(uids.map(uid => `user:${uid}:settings`), [unsubscribe.SETTING]);
	return uids.filter((uid, index) => !unsubscribe.isOff(settings[index] && settings[index][unsubscribe.SETTING]));
};

unsubscribe.stopAllEmails = async function (uid) {
	await user.setSetting(uid, unsubscribe.SETTING, 0);
};

async function loadState(uid, cid) {
	const [exists, categoryName, subscribed, emailSetting] = await Promise.all([
		user.exists(uid),
		categories.getCategoryField(cid, 'name'),
		categoryNotifications.isSubscribed(uid, cid),
		db.getObjectField(`user:${uid}:settings`, unsubscribe.SETTING),
	]);
	return {
		exists,
		categoryName: categoryName || '',
		subscribed,
		emailsOn: !unsubscribe.isOff(emailSetting),
	};
}

// GET: never changes anything (mail scanners and link previews open links), only asks.
unsubscribe.getPage = async function (req, res) {
	const { uid, cid, sig } = req.params;
	if (!unsubscribe.verify(uid, cid, sig)) {
		return res.status(403).render('category-notifications/unsubscribe', {
			title: '[[categorynotifications:unsub.title]]',
			invalid: true,
		});
	}
	const state = await loadState(uid, cid);
	if (!state.exists) {
		return res.status(404).render('category-notifications/unsubscribe', {
			title: '[[categorynotifications:unsub.title]]',
			invalid: true,
		});
	}
	const done = ['category', 'all'].includes(req.query.done) ? req.query.done : '';
	res.render('category-notifications/unsubscribe', {
		title: '[[categorynotifications:unsub.title]]',
		invalid: false,
		categoryName: state.categoryName,
		subscribed: state.subscribed,
		emailsOn: state.emailsOn,
		doneCategory: done === 'category',
		doneAll: done === 'all',
		actionUrl: nconf.get('relative_path') + unsubscribe.getPath(uid, cid),
		settingsUrl: `${nconf.get('relative_path')}/uid/${uid}/settings`,
	});
};

// POST: does it. Mail providers send RFC 8058 one-click requests here
// (body "List-Unsubscribe=One-Click", no cookies, no CSRF token): the signature is the auth.
// The confirmation page's form posts here too, with scope=category or scope=all.
unsubscribe.post = async function (req, res) {
	const { uid, cid, sig } = req.params;
	const body = req.body || {};
	const oneClick = body['List-Unsubscribe'] === 'One-Click';
	if (!unsubscribe.verify(uid, cid, sig)) {
		return res.sendStatus(403);
	}
	const scope = !oneClick && body.scope === 'all' ? 'all' : 'category';
	try {
		if (!await user.exists(uid)) {
			return res.sendStatus(404);
		}
		if (scope === 'all') {
			await unsubscribe.stopAllEmails(uid);
		} else {
			await categoryNotifications.unsubscribe(uid, cid);
		}
	} catch (err) {
		winston.error(`[plugins/category-notifications] unsubscribe failed (uid ${uid}, cid ${cid}): ${err.stack}`);
		return res.sendStatus(500);
	}
	if (oneClick) {
		return res.sendStatus(200);
	}
	res.redirect(303, `${nconf.get('relative_path') + unsubscribe.getPath(uid, cid)}?done=${scope}`);
};
