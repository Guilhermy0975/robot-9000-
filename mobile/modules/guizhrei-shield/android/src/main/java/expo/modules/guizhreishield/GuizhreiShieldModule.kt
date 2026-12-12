package expo.modules.guizhreishield

import android.Manifest
import android.app.role.RoleManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import android.provider.Telephony
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Ponte entre o JavaScript (React Native) e a proteção nativa do Android.
 * No JS: import Shield from '../modules/guizhrei-shield'
 */
class GuizhreiShieldModule : Module() {
  private val context: Context
    get() = requireNotNull(appContext.reactContext) { "Contexto do React indisponível" }

  override fun definition() = ModuleDefinition {
    Name("GuizhreiShield")

    // Estado de cada permissão/papel necessário para a proteção funcionar
    Function("getStatus") {
      val store = ShieldStore(context)
      mapOf(
        "supported" to (Build.VERSION.SDK_INT >= 29),
        "androidVersion" to Build.VERSION.SDK_INT,
        "callScreening" to hasCallScreeningRole(),
        "notificationAccess" to hasNotificationAccess(),
        "contactsPermission" to granted(Manifest.permission.READ_CONTACTS),
        "notificationsPermission" to (Build.VERSION.SDK_INT < 33 || granted(Manifest.permission.POST_NOTIFICATIONS)),
        "configured" to store.hasConfig(),
        "enabled" to store.isEnabled(),
        "smsSilenced" to store.counter("smsSilenced"),
        "callsBlocked" to store.counter("callsBlocked"),
        "defaultSmsApp" to Telephony.Sms.getDefaultSmsPackage(context),
      )
    }

    // Abre o pedido do sistema: "Usar Guizhrei como app de identificação de chamadas e spam?"
    Function("requestCallScreeningRole") {
      if (Build.VERSION.SDK_INT < 29) return@Function false
      val roleManager = context.getSystemService(RoleManager::class.java) ?: return@Function false
      if (!roleManager.isRoleAvailable(RoleManager.ROLE_CALL_SCREENING)) return@Function false
      if (roleManager.isRoleHeld(RoleManager.ROLE_CALL_SCREENING)) return@Function true
      val activity = appContext.currentActivity ?: return@Function false
      activity.startActivityForResult(roleManager.createRequestRoleIntent(RoleManager.ROLE_CALL_SCREENING), REQUEST_ROLE)
      true
    }

    // Abre a tela de "Acesso a notificações" já no Guizhrei (Android 11+) ou na lista geral
    Function("openNotificationAccessSettings") {
      val component = ComponentName(context, SmsNotificationListener::class.java)
      val intent = if (Build.VERSION.SDK_INT >= 30) {
        Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
          .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, component.flattenToString())
      } else {
        Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
      }
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      runCatching { context.startActivity(intent) }
        .recoverCatching {
          context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
        .isSuccess
    }

    // Recebe do app a configuração vinda do servidor (JSON)
    Function("syncConfig") { json: String ->
      ShieldStore(context).saveConfigJson(json)
      true
    }

    // Eventos bloqueados no aparelho que ainda não foram enviados ao servidor (JSON)
    Function("getPendingEvents") {
      ShieldStore(context).pendingJson()
    }

    // Confirma o envio: remove esses eventos do aparelho
    Function("ackEvents") { ids: List<String> ->
      synchronized(ShieldStore.LOCK) { ShieldStore(context).ackPending(ids) }
      true
    }

    // Teste no aparelho: passa uma mensagem pelo motor de verdade
    Function("simulate") { type: String, sender: String, body: String? ->
      val d = ShieldProcessor.process(context, if (type == "call") "call" else "sms", sender, body)
      mapOf("action" to d.action, "rule" to d.rule, "reason" to d.reason, "alert" to d.alert)
    }
  }

  private fun granted(permission: String) =
    context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

  private fun hasCallScreeningRole(): Boolean {
    if (Build.VERSION.SDK_INT < 29) return false
    val rm = context.getSystemService(RoleManager::class.java) ?: return false
    return rm.isRoleAvailable(RoleManager.ROLE_CALL_SCREENING) && rm.isRoleHeld(RoleManager.ROLE_CALL_SCREENING)
  }

  private fun hasNotificationAccess(): Boolean {
    val enabled = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners") ?: return false
    val me = ComponentName(context, SmsNotificationListener::class.java)
    return enabled.split(":").mapNotNull { ComponentName.unflattenFromString(it) }.any { it == me }
  }

  companion object {
    private const val REQUEST_ROLE = 4242
  }
}
