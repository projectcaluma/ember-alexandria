import { service } from "@ember/service";
import Component from "@glimmer/component";
import { task } from "ember-concurrency";
import { task as trackedTask } from "reactiveweb/ember-concurrency";

/**
 * Emulates the host app (ebau): connects the DeepSign service account of the
 * active group. Only shown with `signatureBackend` "deepsign" and if DeepSign
 * is alexandria's backend, the endpoint returns 404 otherwise.
 */
export default class ConnectDeepsignComponent extends Component {
  @service store;
  @service notification;
  @service("alexandria-config") config;

  fetchStatus = task(async () => {
    if (this.config.signatureBackend !== "deepsign") {
      return { available: false };
    }
    try {
      // Only the account of the own group is returned
      const accounts = await this.store.query("deepsign-service-account", {});
      return { available: true, account: accounts[0] };
    } catch {
      return { available: false };
    }
  });

  // After `fetchStatus`, class fields are initialized in order
  status = trackedTask(this, this.fetchStatus, () => [this.config.activeGroup]);

  connect = task({ drop: true }, async () => {
    try {
      const account = await this.store
        .createRecord("deepsign-service-account")
        .save();
      // DeepBox creates the service account and redirects back to
      // `ALEXANDRIA_DEEPSIGN_CALLBACK_REDIRECT_URL`
      window.location.assign(account.connectionUrl);
    } catch (error) {
      console.error(error);
      this.notification.danger("Connecting DeepSign failed.");
    }
  });
}
