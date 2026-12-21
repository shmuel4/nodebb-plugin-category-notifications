

'use strict';

// Loads the plugin without a forum: `nodebb.require` returns in-memory fakes of the core
// modules it uses. Call reset() between tests.

const sets = new Map();
const hashes = new Map();

const db = {
	async isSortedSetMember(key, value) {
		return (sets.get(key) || new Map()).has(String(value));
	},
	async sortedSetAdd(key, score, value) {
		if (!sets.has(key)) {
			sets.set(key, new Map());
		}
		sets.get(key).set(String(value), score);
	},
	async sortedSetRemove(key, value) {
		(sets.get(key) || new Map()).delete(String(value));
	},
	async sortedSetsRemove(keys, value) {
		keys.forEach(key => (sets.get(key) || new Map()).delete(String(value)));
	},
	async getSortedSetRange(key) {
		return [...(sets.get(key) || new Map()).keys()];
	},
	async isSortedSetMembers(key, values) {
		return values.map(v => (sets.get(key) || new Map()).has(String(v)));
	},
	async getObjectField(key, field) {
		const o = hashes.get(key);
		return o && Object.hasOwn(o, field) ? o[field] : null;
	},
	async getObjectsFields(keys, fields) {
		return keys.map((key) => {
			const o = hashes.get(key) || {};
			return Object.fromEntries(fields.map(f => [f, Object.hasOwn(o, f) ? o[f] : null]));
		});
	},
	async setObjectField(key, field, value) {
		hashes.set(key, { ...(hashes.get(key) || {}), [field]: value });
	},
	sets,
	hashes,
};

const config = { secret: 'test-secret', url: 'https://forum.example', relative_path: '' };
const nconf = {
	get: key => config[key],
	config,
};

const sentEmails = [];
const emailer = {
	async send(template, uid, params) {
		sentEmails.push({ template, uid, params });
	},
};

const pluginSettings = { type: 'email' };
const meta = {
	config: { title: 'Forum', defaultLang: 'en-GB' },
	settings: {
		async get() {
			return { ...pluginSettings };
		},
	},
};

const users = new Set(['1', '2', '3', '4']);
const user = {
	async exists(uid) {
		return users.has(String(uid));
	},
	async setSetting(uid, key, value) {
		await db.setObjectField(`user:${uid}:settings`, key, value);
	},
	blocks: {
		async filterUids(uid, uids) {
			return uids;
		},
	},
	async getNotificationDisplayname() {
		return 'author';
	},
	async getUserFields(uid) {
		return { uid, username: 'author', userslug: 'author' };
	},
	users,
};

const categories = {
	names: { 5: 'News', 6: 'Other' },
	watchStates: { ignoring: 1, notwatching: 2, tracking: 3, watching: 4 },
	watching: new Map(), // cid -> Set(uid) watching it in core
	async getUidsWatchStates(cid, uids) {
		const w = categories.watching.get(String(cid)) || new Set();
		return uids.map(uid => (w.has(String(uid)) ? 4 : 2));
	},
	async getCategoryField(cid, field) {
		return field === 'name' ? (categories.names[cid] || null) : null;
	},
	async getCategoryFields(cid) {
		return { name: categories.names[cid], slug: `${cid}/slug` };
	},
};

const privileges = {
	categories: {
		async can() {
			return true;
		},
		async filterUids(priv, cid, uids) {
			return uids;
		},
	},
};

const topics = {
	followers: new Map(), // tid -> [uid]
	async getFollowers(tid) {
		return topics.followers.get(String(tid)) || [];
	},
	async filterIgnoringUids(tid, uids) {
		return uids;
	},
	async getNotificationTitle() {
		return 'title';
	},
};

const translator = {
	compile: (...args) => `[[${args.join(', ')}]]`,
	async translate(str) {
		return str;
	},
};

const notifications = {
	async create(data) {
		return data;
	},
	push() {},
};

const routeHelpers = {
	pageRoutes: [],
	setupPageRoute(router, path, middlewares, controller) {
		routeHelpers.pageRoutes.push({ path, controller });
	},
	setupAdminPageRoute() {},
	tryRoute: fn => fn,
};

const winston = { error() {}, warn() {}, info() {} };

const modules = {
	nconf,
	winston,
	'./src/database': db,
	'./src/meta': meta,
	'./src/emailer': emailer,
	'./src/notifications': notifications,
	'./src/user': user,
	'./src/topics': topics,
	'./src/categories': categories,
	'./src/privileges': privileges,
	'./src/translator': translator,
	'./src/routes/helpers': routeHelpers,
	'./src/socket.io/plugins': {},
};

global.nodebb = {
	require(name) {
		if (!Object.hasOwn(modules, name)) {
			throw new Error(`harness: no fake for ${name}`);
		}
		return modules[name];
	},
};

function reset() {
	sets.clear();
	hashes.clear();
	sentEmails.length = 0;
	pluginSettings.type = 'email';
	pluginSettings.replies = undefined;
	categories.watching.clear();
	topics.followers.clear();
}

// Minimal Express-like response
function fakeRes() {
	const res = {
		statusCode: 200,
		rendered: null,
		redirected: null,
		status(code) {
			res.statusCode = code;
			return res;
		},
		sendStatus(code) {
			res.statusCode = code;
			res.sent = true;
			return res;
		},
		render(template, data) {
			res.rendered = { template, data };
			return res;
		},
		redirect(code, url) {
			res.statusCode = code;
			res.redirected = url;
			return res;
		},
	};
	return res;
}

module.exports = {
	db, nconf, emailer, meta, user, categories, topics, translator, routeHelpers,
	pluginSettings, sentEmails, reset, fakeRes,
};
