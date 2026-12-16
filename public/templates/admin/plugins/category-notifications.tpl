
<div class="acp-page-container">
	<!-- IMPORT admin/partials/settings/header.tpl -->

	<div class="row m-0">
		<div id="spy-container" class="col-12  px-0 mb-4" tabindex="0">
			<form class="form category-notifications-settings">
				<div class="">
					<label class="form-label" for="notificationSetting">Notification Setting</label>
					<select id="notificationSetting" name="type" class="form-select" >
						<option value="email">Send Email Only</option>
						<option value="notification">Send Notification Only</option>
						<option value="both">Send Both Email and Notification</option>
					</select>
				</div>
				<div class="form-check form-switch mt-3">
					<input class="form-check-input" type="checkbox" id="replies" name="replies" />
					<label class="form-check-label" for="replies">{{tx("categorynotifications:admin.replies")}}</label>
					<p class="form-text">{{tx("categorynotifications:admin.replies-help")}}</p>
				</div>
			</form>
		</div>

		<!-- IMPORT admin/partials/settings/toc.tpl -->
	</div>
</div>
