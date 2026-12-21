'use strict';

const winston = nodebb.require('winston');
const meta = nodebb.require('./src/meta');
const translator = nodebb.require('./src/translator');

const routes = require('./routes');
const categoryNotification = require('./categoryNotifications');
const unsubscribe = require('./unsubscribe');

const library = module.exports;

function logError(err) {
	winston.error(`[plugins/category-notifications] ${err.stack}`);
}

library.init = async (params) => {
	require('./websockets');
	routes.init(params);
};

library.adminMenu = function (menu) {
	menu.plugins.push({
		route: '/plugins/category-notifications',
		icon: 'fa-pencil',
		name: 'Category Notifications',
	});
	return menu;
};

library.onTopicPost = function (data) {
	categoryNotification.onTopicPost(data.topic).catch(logError);
};

library.onScheduledTopicsNotify = function (data) {
	categoryNotification.onScheduledTopicsNotify(data).catch(logError);
};

library.onTopicReply = function (data) {
	categoryNotification.onTopicReply(data.post).catch(logError);
};

library.onUserDelete = function (data) {
	categoryNotification.onUserDelete(data).catch(logError);
};

async function sendsEmails() {
	const settings = await meta.settings.get('category-notifications');
	return ['email', 'both'].includes(settings.type || 'email');
}

// A switch on the user's account settings page; the theme's settings script saves every
// [data-property] input with the rest of the settings (checkbox -> 1 / 0).
library.addUserSetting = async function (data) {
	if (!await sendsEmails()) {
		return data;
	}
	const { settings } = data;
	const checked = !unsubscribe.isOff(settings && settings[unsubscribe.SETTING]);
	const html = `<div class="form-check form-switch">
	<input class="form-check-input" type="checkbox" role="switch" id="${unsubscribe.SETTING}" data-property="${unsubscribe.SETTING}"${checked ? ' checked' : ''}/>
	<label class="form-check-label text-sm" for="${unsubscribe.SETTING}">[[categorynotifications:settings.email]]</label>
</div>
<p class="form-text text-xs">[[categorynotifications:settings.email-help]]</p>`;
	const lang = (settings && settings.userLang) || meta.config.defaultLang || 'en-GB';
	data.customSettings.push({
		title: '[[categorynotifications:settings.title]]',
		content: await translator.translate(html, lang),
	});
	return data;
};

// The reply notification's own type: a row of its own in the account settings ("When a reply is posted in a category
// I subscribed to"); core's own types already include the new-topic one
library.addNotificationType = async function (data) {
	const type = categoryNotification.notificationTypes.reply;
	if (data && Array.isArray(data.types) && !data.types.includes(type)) {
		data.types.push(type);
	}
	return data;
};

library.saveUserSetting = async function (data) {
	if (data.data && Object.hasOwn(data.data, unsubscribe.SETTING)) {
		data.settings[unsubscribe.SETTING] = unsubscribe.isOff(data.data[unsubscribe.SETTING]) ? 0 : 1;
	}
	return data;
};
