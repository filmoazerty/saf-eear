package expo.modules.safeear

import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Handler
import android.os.Looper
import android.telephony.SmsManager
import android.view.KeyEvent
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SafeearModule : Module() {
  private var session: MediaSession? = null
  private var clickCount = 0
  private var timeoutMs = 1600L
  private val handler = Handler(Looper.getMainLooper())
  private val flushClicks = Runnable {
    if (clickCount > 0) {
      sendEvent("onHeadsetClicks", mapOf("count" to clickCount))
      clickCount = 0
    }
  }

  override fun definition() = ModuleDefinition {
    Name("Safeear")
    Events("onHeadsetClicks")

    Function("startListening") { delay: Int ->
      timeoutMs = delay.toLong().coerceIn(1000L, 2500L)
      val context = appContext.reactContext ?: return@Function false
      if (session == null) {
        session = MediaSession(context, "SAFEear").apply {
          setCallback(object : MediaSession.Callback() {
            override fun onMediaButtonEvent(mediaButtonIntent: android.content.Intent): Boolean {
              val event = mediaButtonIntent.getParcelableExtra<KeyEvent>(android.content.Intent.EXTRA_KEY_EVENT) ?: return false
              if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0 && event.keyCode in setOf(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PAUSE, KeyEvent.KEYCODE_MEDIA_NEXT, KeyEvent.KEYCODE_MEDIA_PREVIOUS)) {
                clickCount++
                handler.removeCallbacks(flushClicks)
                handler.postDelayed(flushClicks, timeoutMs)
                return true
              }
              return false
            }
          })
          setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS or MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS)
          setPlaybackState(PlaybackState.Builder().setState(PlaybackState.STATE_PLAYING, 0, 1f).setActions(PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_SKIP_TO_PREVIOUS).build())
          isActive = true
        }
      }
      true
    }

    Function("stopListening") {
      handler.removeCallbacks(flushClicks)
      clickCount = 0
      session?.isActive = false
      session?.release()
      session = null
    }

    Function("sendSms") { number: String, message: String ->
      val manager = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.S) {
        appContext.reactContext?.getSystemService(SmsManager::class.java)
      } else {
        @Suppress("DEPRECATION")
        SmsManager.getDefault()
      } ?: throw IllegalStateException("Service SMS indisponible")
      val parts = manager.divideMessage(message)
      if (parts.size > 1) manager.sendMultipartTextMessage(number, null, parts, null, null)
      else manager.sendTextMessage(number, null, message, null, null)
      true
    }

    OnDestroy {
      handler.removeCallbacks(flushClicks)
      session?.release()
      session = null
    }
  }
}
