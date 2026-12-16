'use strict';

const winston = nodebb.require('winston');

const routes = require('./routes');
const categoryNotification = require('./categoryNotifications');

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

