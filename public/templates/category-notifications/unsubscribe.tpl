<div class="category-notifications-unsubscribe mx-auto py-3" style="max-width: 640px;">
	<h2 class="fs-4 mb-3">{{tx("categorynotifications:unsub.title")}}</h2>

	{{{ if invalid }}}
	<div class="alert alert-warning">
		<p class="mb-0">{{tx("categorynotifications:unsub.invalid")}}</p>
	</div>
	{{{ else }}}

	{{{ if doneCategory }}}
	<div class="alert alert-success">
		<p class="mb-0">{{tx("categorynotifications:unsub.done-category", categoryName)}}</p>
	</div>
	{{{ end }}}
	{{{ if doneAll }}}
	<div class="alert alert-success">
		<p class="mb-0">{{tx("categorynotifications:unsub.done-all")}}</p>
	</div>
	{{{ end }}}

	{{{ if subscribed }}}
	<form method="post" action="{actionUrl}" class="mb-4">
		<input type="hidden" name="scope" value="category" />
		<p>{{tx("categorynotifications:unsub.confirm-category", categoryName)}}</p>
		<button type="submit" class="btn btn-primary">{{tx("categorynotifications:unsub.button-category")}}</button>
	</form>
	{{{ else }}}
	{{{ if !doneCategory }}}
	<p>{{tx("categorynotifications:unsub.not-subscribed", categoryName)}}</p>
	{{{ end }}}
	{{{ end }}}

	{{{ if emailsOn }}}
	<form method="post" action="{actionUrl}" class="mb-4">
		<input type="hidden" name="scope" value="all" />
		<p>{{tx("categorynotifications:unsub.confirm-all")}}</p>
		<button type="submit" class="btn btn-outline-secondary">{{tx("categorynotifications:unsub.button-all")}}</button>
	</form>
	{{{ else }}}
	{{{ if !doneAll }}}
	<p>{{tx("categorynotifications:unsub.all-off")}}</p>
	{{{ end }}}
	{{{ end }}}

	<p class="text-secondary text-sm">{{tx("categorynotifications:unsub.settings-hint", settingsUrl)}}</p>
	{{{ end }}}

	<hr />
	<p class="mb-0">
		<a href="{config.relative_path}/">{{tx("notifications:back-to-home", config.siteTitle)}}</a>
	</p>
</div>
