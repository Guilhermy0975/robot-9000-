package expo.modules.guizhreishield

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.ContactsContract
import android.telephony.PhoneNumberUtils

/**
 * Ponto único de decisão usado pelo serviço de ligações e pelo leitor de
 * notificações de SMS: normaliza o remetente, roda o motor, guarda o evento
 * e avisa o usuário quando detecta um ataque.
 */
object ShieldProcessor {
  private const val CHANNEL_ID = "guizhrei_alerts"
  private const val ALERT_NOTIFICATION_ID = 7001

  /** Converte o número para E.164 (+55...). Remetentes com letras viram MAIÚSCULAS. */
  fun normalizeSender(raw: String?): String? {
    val value = raw?.trim().orEmpty()
    if (value.isEmpty()) return null
    if (value.any { it.isLetter() }) {
      val clean = value.filter { it.isLetterOrDigit() || it in " ._-" }.take(11).trim()
      return clean.uppercase().ifEmpty { null }
    }
    val digits = value.filter { it.isDigit() }
    if (digits.length in 3..6) return digits // código curto, ex.: 28888
    return PhoneNumberUtils.formatNumberToE164(value, "BR")
      ?: if (value.startsWith("+")) "+$digits" else null
  }

  /** O número está salvo na agenda do celular? (só se o usuário deu permissão) */
  fun isContactNumber(context: Context, number: String): Boolean {
    if (!hasContactsPermission(context) || number.none { it.isDigit() }) return false
    val uri = Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode(number))
    return runCatching {
      context.contentResolver.query(uri, arrayOf(ContactsContract.PhoneLookup._ID), null, null, null)
        ?.use { it.count > 0 } ?: false
    }.getOrDefault(false)
  }

  /** Existe contato com esse nome? (a notificação de SMS mostra o nome, não o número) */
  fun isContactName(context: Context, name: String): Boolean {
    if (!hasContactsPermission(context)) return false
    return runCatching {
      context.contentResolver.query(
        ContactsContract.Contacts.CONTENT_URI,
        arrayOf(ContactsContract.Contacts._ID),
        "${ContactsContract.Contacts.DISPLAY_NAME} = ?",
        arrayOf(name),
        null,
      )?.use { it.count > 0 } ?: false
    }.getOrDefault(false)
  }

  private fun hasContactsPermission(context: Context) =
    context.checkSelfPermission(Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED

  /**
   * Decide o que fazer com um SMS/ligação.
   * @param senderIsContact já se sabe que é contato (ex.: nome da agenda na notificação)
   */
  fun process(
    context: Context,
    type: String,
    rawSender: String?,
    body: String?,
    senderIsContact: Boolean = false,
    now: Long = System.currentTimeMillis(),
  ): Decision {
    val store = ShieldStore(context)
    val sender = normalizeSender(rawSender) ?: "DESCONHECIDO"

    synchronized(ShieldStore.LOCK) {
      if (!store.isEnabled()) {
        return Decision("allowed", null, "Proteção pausada no aparelho")
      }

      val trustContacts = store.trustContacts()
      val isContact = { s: String ->
        (s == sender && senderIsContact) || (trustContacts && isContactNumber(context, s))
      }

      val incoming = Incoming(type, sender, body, now)
      val decision = SpamEngine.analyze(incoming, store.engineConfig(), store.recent(now), isContact)

      decision.tempBlockUntil?.let { store.setLocalTempBlock(it) }
      store.addRecent(RecentEvent(type, sender, decision.isOtp, now), now)

      // Só bloqueios e alertas vão para o servidor (o resto fica só no aparelho)
      if (decision.blocked || decision.alert) store.addPending(incoming, decision)
      if (decision.blocked) store.increment(if (type == "call") "callsBlocked" else "smsSilenced")

      if (decision.alert) showAttackAlert(context, decision)
      return decision
    }
  }

  /** Notificação do próprio Guizhrei avisando do ataque. */
  private fun showAttackAlert(context: Context, decision: Decision) {
    if (Build.VERSION.SDK_INT >= 33 &&
      context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
    ) return

    val nm = context.getSystemService(NotificationManager::class.java) ?: return
    if (Build.VERSION.SDK_INT >= 26) {
      nm.createNotificationChannel(
        NotificationChannel(CHANNEL_ID, "Alertas de ataque", NotificationManager.IMPORTANCE_HIGH),
      )
    }
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
    val pending = launch?.let {
      PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    val builder = newBuilder(context)

    val notification = builder
      .setSmallIcon(context.applicationInfo.icon)
      .setContentTitle("Ataque de multi-spam detectado")
      .setContentText("${decision.reason}. Desconhecidos ficam bloqueados por alguns minutos.")
      .setAutoCancel(true)
      .apply { pending?.let { setContentIntent(it) } }
      .build()
    nm.notify(ALERT_NOTIFICATION_ID, notification)
  }

  @Suppress("DEPRECATION")
  private fun newBuilder(context: Context): Notification.Builder =
    if (Build.VERSION.SDK_INT >= 26) Notification.Builder(context, CHANNEL_ID) else Notification.Builder(context)
}
