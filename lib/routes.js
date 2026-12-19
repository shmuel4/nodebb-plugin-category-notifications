'use strict';

const unsubscribe = require('./unsubscribe');

const routes = module.exports;

routes.init = function (params) {
	const routesHelpers = nodebb.require('./src/routes/helpers');
	routesHelpers.setupAdminPageRoute(params.router, '/admin/plugins/category-notifications', (req, res) => {
		res.render('admin/plugins/category-notifications', {
			title: 'Category Notifications',
		});
	});

	// Same shape as core's /email/unsubscribe/:token: a page for GET, and a bare POST without
	// CSRF middleware so mail providers can one-click it (RFC 8058); the signature is the auth.
	const path = `${unsubscribe.PATH}/:uid/:cid/:sig`;
	routesHelpers.setupPageRoute(params.router, path, [], unsubscribe.getPage);
	params.router.post(path, routesHelpers.tryRoute(unsubscribe.post));
};
