package expo.modules.guizhreishield

import android.os.Build
import android.telecom.Call
import android.telecom.CallScreeningService

/**
 * Bloqueio REAL de ligações (Android 10+).
 *
 * O Android chama este serviço a cada ligação recebida de número que NÃO está
 * na agenda, desde que o usuário tenha escolhido o Guizhrei como
 * "app de identificação de chamadas e spam" (papel ROLE_CALL_SCREENING).
 * Precisamos responder em poucos segundos, por isso o motor roda localmente.
 */
class ShieldCallScreeningService : CallScreeningService() {

  override fun onScreenCall(details: Call.Details) {
    // Só ligações recebidas (no Android 10+ dá para saber a direção)
    if (Build.VERSION.SDK_INT >= 29 && details.callDirection != Call.Details.DIRECTION_INCOMING) {
      respondToCall(details, CallResponse.Builder().build())
      return
    }

    val store = ShieldStore(this)
    val number = details.handle?.schemeSpecificPart

    val decision = runCatching {
      if (!store.blockCalls()) null
      // Número oculto: tratado como desconhecido
      else ShieldProcessor.process(this, "call", number ?: "OCULTO", null)
    }.getOrNull()

    val response = if (decision?.blocked == true) {
      CallResponse.Builder()
        .setDisallowCall(true)      // não deixa a ligação chegar
        .setRejectCall(true)        // recusa (quem liga ouve como ocupado)
        .setSkipNotification(true)  // não mostra "chamada perdida"
        .setSkipCallLog(false)      // mantém no histórico do telefone
        .build()
    } else {
      CallResponse.Builder().build() // deixa tocar normalmente
    }
    respondToCall(details, response)
  }
}
