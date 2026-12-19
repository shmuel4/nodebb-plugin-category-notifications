'use strict';

const async = require('async');

const nconf = nodebb.require('nconf');
const db = nodebb.require('./src/database');
const meta = nodebb.require('./src/meta');
const emailer = nodebb.require('./src/emailer');
const notifications = nodebb.require('./src/notifications');
const user = nodebb.require('./src/user');
const topics = nodebb.require('./src/topics');
const categories = nodebb.require('./src/categories');
const privileges = nodebb.require('./src/privileges');
const tx = nodebb.require('./src/translator');

const categoryNotifications = module.exports;

// required after the exports object exists: unsubscribe.js requires this file back
const unsubscribe = require('./unsubscribe');

categoryNotifications.isSubscribed = async function (uid, cid) {
	return await db.isSortedSetMember(`cid:${cid}:subscribed:uids`, uid);
};

categoryNotifications.subscribe = async function (uid, cid) {
	const canRead = await privileges.categories.can('topics:read', cid, uid);
	if (!canRead) {
		throw new Error('[[error:no-privileges]]');
	}
	await db.sortedSetAdd(`cid:${cid}:subscribed:uids`, Date.now(), uid);
};

categoryNotifications.unsubscribe = async function (uid, cid) {
	await db.sortedSetRemove(`cid:${cid}:subscribed:uids`, uid);
};

categoryNotifications.onUserDelete = async function (data) {
	const cids = await db.getSortedSetRange('categories:cid', 0, -1);
	await db.sortedSetsRemove(
		cids.map(cid => `cid:${cid}:subscribed:uids`),
		data.uid
	);
};

async function getSubscribers(cid, exceptUid) {
	let uids = await db.getSortedSetRange(`cid:${cid}:subscribed:uids`, 0, -1);
	uids = uids.filter(uid => String(uid) !== String(exceptUid));
	return await privileges.categories.filterUids('topics:read', cid, uids);
}

// Core's notification types for the same events. Users set them in their account settings
// ("When a topic is posted in a watched category", "When a reply is posted in a watched topic").
const notificationTypes = {
	topic: 'new-topic-in-category',
	reply: 'new-reply',
};

// Subscribing to a category is an explicit opt-in, so the user's setting for the matching core
// type only takes away channels: "None" drops both, "Email only" drops the notification.
// "Notification only" is core's default and cannot tell a choice from no choice, so it does not
// stop emails.
const blockedChannels = {
	none: ['notification', 'email'],
	email: ['notification'],
};

async function filterByUserSettings(uids, type, channel) {
	if (!uids.length) {
		return uids;
	}
	const field = `notificationType_${type}`;
	const userSettings = await db.getObjectsFields(uids.map(uid => `user:${uid}:settings`), [field]);
	return uids.filter((uid, index) => {
		const value = (userSettings[index] && userSettings[index][field]) || meta.config[field];
		return !(Object.hasOwn(blockedChannels, value) && blockedChannels[value].includes(channel));
	});
}

// The plugin's own switch in the user's account settings turns off all of its emails
async function filterByChannel(uids, channel) {
	return channel === 'email' ? await unsubscribe.filterEmailEnabled(uids) : uids;
}

async function getTopicRecipients(topic, channel) {
	let uids = await getSubscribers(topic.cid, topic.user.uid);
	uids = await filterByChannel(uids, channel);
	return await filterByUserSettings(uids, notificationTypes.topic, channel);
}

async function getReplyRecipients(post, channel) {
	let uids = await getSubscribers(post.topic.cid, post.user.uid);
	uids = await topics.filterIgnoringUids(post.topic.tid, uids);
	uids = await filterByChannel(uids, channel);
	return await filterByUserSettings(uids, notificationTypes.reply, channel);
}

categoryNotifications.onTopicPost = async function (topic) {
	// Scheduled topics are announced when they are published (see onScheduledTopicsNotify)
	if (!topic || topic.scheduled || topic.deleted) {
		return;
	}
	const settings = await meta.settings.get('category-notifications');
	settings.type = settings.type || 'email';

	if (settings.type === 'notification') {
		await sendTopicNotification(topic);
	} else if (settings.type === 'email') {
		await sendTopicEmail(topic);
	} else if (settings.type === 'both') {
		await Promise.all([
			sendTopicEmail(topic),
			sendTopicNotification(topic),
		]);
	}
};

// Core does not pass the author and category of topics published from the schedule
categoryNotifications.onScheduledTopicsNotify = async function ({ topics: topicsData }) {
	await Promise.all(topicsData.map(async (topic) => {
		const [userData, category] = await Promise.all([
			user.getUserFields(topic.uid, ['uid', 'username', 'userslug', 'picture']),
			categories.getCategoryFields(topic.cid, ['name', 'slug']),
		]);
		await categoryNotifications.onTopicPost({
			...topic,
			user: userData,
			category: category,
			scheduled: false,
			deleted: false,
		});
	}));
};

categoryNotifications.onTopicReply = async function (post) {
	if (!post || !post.topic || post.topic.scheduled || post.topic.deleted) {
		return;
	}
	const settings = await meta.settings.get('category-notifications');
	// Off unless the admin turns it on in the ACP
	if (settings.replies !== 'on') {
		return;
	}
	settings.type = settings.type || 'email';

	if (settings.type === 'notification') {
		await sendPostNotification(post);
	} else if (settings.type === 'email') {
		await sendPostEmail(post);
	} else if (settings.type === 'both') {
		await Promise.all([
			sendPostEmail(post),
			sendPostNotification(post),
		]);
	}
};

async function sendTopicNotification(topic) {
	const uids = await getTopicRecipients(topic, 'notification');
	if (!uids.length) {
		return;
	}
	const [displayName, topicTitle] = await Promise.all([
		user.getNotificationDisplayname(topic.user.uid),
		topics.getNotificationTitle(topic.tid),
	]);
	const notification = await notifications.create({
		bodyShort: tx.compile(
			'notifications:user-posted-topic',
			displayName,
			topicTitle,
		),
		bodyLong: topic.mainPost.content,
		pid: topic.mainPost.pid,
		path: `/post/${topic.mainPost.pid}`,
		nid: `tid:${topic.tid}:uid:${topic.uid}`,
		tid: topic.tid,
		from: topic.uid,
	});
	notifications.push(notification, uids);
}

async function sendTopicEmail(topic) {
	let uids = await getTopicRecipients(topic, 'email');
	uids = await user.blocks.filterUids(topic.user.uid, uids);
	if (!uids.length) {
		return;
	}

	const tpl = 'categoryNotifications_topic';
	const params = {
		subject: tx.compile('categorynotifications:new-topic-in', topic.category.name),
		site_title: meta.config.title || 'NodeBB',
		url: nconf.get('url'),
		title: topic.title,
		topicSlug: topic.slug,
		category: {
			name: topic.category.name,
			slug: topic.category.slug,
		},
		content: topic.mainPost.content,
		user: {
			slug: topic.user.userslug,
			name: topic.user.username,
			picture: topic.user.picture,
		},
	};
	await sendEmailToUids(uids, topic.cid, tpl, params);
}

async function sendPostNotification(post) {
	const uids = await getReplyRecipients(post, 'notification');
	if (!uids.length) {
		return;
	}
	const [displayName, topicTitle] = await Promise.all([
		user.getNotificationDisplayname(post.user.uid),
		topics.getNotificationTitle(post.topic.tid),
	]);

	const notification = await notifications.create({
		bodyShort: tx.compile(
			'notifications:user-posted-to',
			displayName,
			topicTitle
		),
		bodyLong: post.content,
		pid: post.pid,
		path: `/post/${post.pid}`,
		nid: `tid:${post.topic.tid}:pid:${post.pid}:uid:${post.uid}`,
		tid: post.topic.tid,
		from: post.uid,
	});
	notifications.push(notification, uids);
}

async function sendPostEmail(post) {
	let uids = await getReplyRecipients(post, 'email');
	uids = await user.blocks.filterUids(post.user.uid, uids);
	if (!uids.length) {
		return;
	}
	const category = await categories.getCategoryFields(post.topic.cid, ['name', 'slug']);
	const tpl = 'categoryNotifications_post';
	const params = {
		subject: tx.compile('categorynotifications:new-reply-in', post.topic.title),
		site_title: meta.config.title || 'NodeBB',
		url: nconf.get('url'),
		title: post.topic.title,
		topicSlug: post.topic.slug,
		category: category,
		content: post.content,
		user: {
			slug: post.user.userslug,
			name: post.user.username,
			picture: post.user.picture,
		},
		pid: post.pid,
	};
	await sendEmailToUids(uids, post.topic.cid, tpl, params);
}

async function sendEmailToUids(uids, cid, tpl, params) {
	let errorLogged = false;
	await async.eachLimit(uids, 50, async (uid) => {
		const userParams = {
			...params,
			headers: { ...params.headers, ...unsubscribe.getHeaders(uid, cid) },
			categoryUnsubscribeUrl: unsubscribe.getUrl(uid, cid),
		};
		await emailer.send(tpl, uid, userParams).catch((err) => {
			if (!errorLogged) {
				console.error(err.stack);
				errorLogged = true;
			}
		});
	});
}
