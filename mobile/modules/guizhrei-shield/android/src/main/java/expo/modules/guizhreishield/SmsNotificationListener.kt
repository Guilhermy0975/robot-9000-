package expo.modules.guizhreishield

import android.app.Notification
import android.os.Build
import android.provider.Telephony
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

/**
 * Silencia os SMS de ataque.
 *
 * Sem ser o app de SMS padrão, nenhum app consegue impedir que um SMS chegue
 * na caixa de entrada. O que fazemos aqui: com o "acesso a notificações"
 * liberado pelo usuário, lemos a notificação que o app de SMS mostra
 * (remetente + texto), rodamos o motor e, se for ataque, removemos a
 * notificação. O celular não toca nem vibra a cada código; a mensagem
 * continua na caixa de entrada, mas o usuário não é bombardeado.
 *
 * Vantagem: não precisa da permissão RECEIVE_SMS, que o Google Play restringe.
 */
class SmsNotificationListener : NotificationListenerService() {

  // Evita contar duas vezes a mesma mensagem (o app de SMS atualiza a notificação)
  private val seen = LinkedHashMap<String, Long>()

  override fun onNotificationPosted(sbn: StatusBarNotification) {
    runCatching { handle(sbn) }
  }

  private fun handle(sbn: StatusBarNotification) {
    val store = ShieldStore(this)
    if (!store.isEnabled() || !store.silenceSms()) return

    // Só olhamos as notificações do app de SMS padrão do celular
    val smsPackage = Telephony.Sms.getDefaultSmsPackage(this) ?: return
    if (sbn.packageName != smsPackage) return

    val n = sbn.notification
    if ((n.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return // resumo do grupo, não é mensagem

    val (sender, body) = extractMessage(n) ?: return

    // Dedup: mesma notificação + mesmo texto nos últimos 2 minutos
    val now = System.currentTimeMillis()
    val key = "${sbn.key}|${body.hashCode()}"
    seen.entries.removeAll { now - it.value > 120_000 }
    if (seen.containsKey(key)) return
    seen[key] = now

    // A notificação costuma mostrar o NOME se o remetente está na agenda
    val senderIsContact = sender.any { it.isLetter() } && ShieldProcessor.isContactName(this, sender)

    val decision = ShieldProcessor.process(this, "sms", sender, body, senderIsContact = senderIsContact)
    if (decision.blocked) {
      cancelNotification(sbn.key)
    }
  }

  /** Lê remetente e texto da notificação (formato MessagingStyle ou título/texto). */
  private fun extractMessage(n: Notification): Pair<String, String>? {
    val extras = n.extras ?: return null

    // Formato moderno: lista de mensagens; pegamos a última
    val messages = if (Build.VERSION.SDK_INT >= 33) {
      extras.getParcelableArray(Notification.EXTRA_MESSAGES, android.os.Parcelable::class.java)
    } else {
      @Suppress("DEPRECATION") extras.getParcelableArray(Notification.EXTRA_MESSAGES)
    }
    val last = messages?.lastOrNull() as? android.os.Bundle
    if (last != null) {
      val text = last.getCharSequence("text")?.toString()
      val senderName = last.getCharSequence("sender")?.toString()
        ?: extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE)?.toString()
        ?: extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()
      if (!text.isNullOrBlank() && !senderName.isNullOrBlank()) return senderName to text
    }

    // Formato simples
    val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()
    val text = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: extras.getCharSequence(Notification.EXTRA_TEXT))?.toString()
    if (title.isNullOrBlank() || text.isNullOrBlank()) return null
    return title to text
  }
}
