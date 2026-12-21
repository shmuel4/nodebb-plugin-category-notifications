# Category Notifications

This plugin allows users to subscribe to categories and get notifications whenever a new topic or post is made.

In the administrative settings, you can choose how users are notified: Notification (via header dropdown), Email, or both.

Notifications for every new reply are off by default. To send them as well, turn on "Notify subscribers about every new reply" in the plugin's ACP page.

## Notification types

The notifications have types, so the forum (and other plugins) can tell them apart and users can set them:

- A new topic is core's own `new-topic-in-category` ("When a topic is posted in a watched category").
- A reply is `new-reply-in-category`, a type of its own with its own row in the account settings ("When a reply is posted in a category I subscribed to"). Until a user saves that row, the user's setting for core's "new reply" applies, as it did before the type existed.
- Every notification carries the category's `cid`, and its own nid (`categorynotif:topic:<tid>`, `categorynotif:post:<pid>`), so it never overwrites core's notification for the same topic.
- A user that core already notifies about the same event gets it from core only: a category's watchers get no second "new topic", and a topic's followers no second "new reply".

The forum app's plugin (`nodebb-plugin-core-app`) puts these notifications in a notification channel per category.

## Stopping the emails

Every email has `List-Id`, `List-Unsubscribe` and `List-Unsubscribe-Post` headers, so mail clients show their own unsubscribe button and filters can match the list (in Gmail: `list:cid-<cid>.category-notifications.<forum host>`). The footer links to a signed page (`/category-notifications/unsubscribe/:uid/:cid/:sig`, no login needed) where the recipient can unsubscribe from that category or stop all of the plugin's emails. A mail provider's one-click request (RFC 8058) unsubscribes from that category.

Users can also turn off all of these emails with the "Send me emails about categories I subscribed to" switch on their account settings page. It is on unless they turn it off, and it does not affect in-forum notifications.

## Installation

1. Install this plugin via the ACP page of your NodeBB installation.
1. Activate and reload your NodeBB

