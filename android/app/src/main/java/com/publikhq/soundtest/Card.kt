package com.publikhq.soundtest

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log

/** What the page says about the song: its name, and the words in the language of the app. */
internal class CardText(val title: String, val play: String, val pause: String, val close: String, val song: String)

/**
 * The song in the notification bar and on the lock screen, and the buttons of a headset. Android lets LabBand sound behind another app and behind a dark screen only with it.
 *
 * It is there while a song plays. After Pause on the card itself it waits [WAIT] for Play, without a service. All of it runs on the main thread.
 */
internal object Card {
    const val PLAY = "play"
    const val PAUSE = "pause"
    const val CLOSE = "close"
    private const val CHANNEL = "song"
    private const val ID = 7
    private const val WAIT = 300_000L

    private val main = Handler(Looper.getMainLooper())
    private var text = CardText("LabBand", "Play", "Pause", "Close", "Song")
    private var session: MediaSession? = null
    private var service: CardService? = null
    private var playing = false
    private val end = Runnable { service?.let { hide(it) } ?: context?.let { hide(it) } }
    private var context: Context? = null

    /** Android knows that a song plays, so the song may go on behind another app. */
    @Volatile var holds = false
        private set

    fun show(context: Context, text: CardText): Unit = onMain {
        this.context = context
        this.text = text
        playing = true
        tell(context)
        service?.let { hold(it) } ?: try { context.startService(intent(context, null)) } catch (e: IllegalStateException) { Log.w("Studio", "no card", e) } // the app went to the back just now
    }

    /** Pause on the card. The sound is off, and the card waits for Play. */
    fun pause(context: Context): Unit = onMain {
        if (session == null) return@onMain
        playing = false
        tell(context)
        holds = false
        service?.run { stopForeground(Service.STOP_FOREGROUND_DETACH); stopSelf() }
        service = null
        context.getSystemService(NotificationManager::class.java).notify(ID, card(context))
        main.postDelayed(end, WAIT)
    }

    fun hide(context: Context): Unit = onMain {
        playing = false
        main.removeCallbacks(end)
        holds = false
        service?.run { stopForeground(Service.STOP_FOREGROUND_REMOVE); stopSelf() }
        service = null
        session?.release()
        session = null
        context.getSystemService(NotificationManager::class.java).cancel(ID)
    }

    /** The service began. With `promised`, Android closes the app when the card does not come now. */
    fun begin(service: CardService, promised: Boolean) {
        if (!playing && !promised) return service.stopSelf() // the song ended in the meantime
        playing = true
        tell(service)
        hold(service)
    }
    fun gone(service: CardService) { if (this.service === service) { this.service = null; holds = false } }

    private fun onMain(work: () -> Unit) { if (Looper.myLooper() == main.looper) work() else main.post(work) }

    private fun hold(service: CardService) {
        this.service = service
        try { service.startForeground(ID, card(service)); holds = true } catch (e: IllegalStateException) { Log.w("Studio", "no card", e); holds = false }
    }

    private fun intent(context: Context, action: String?) = Intent(context, CardService::class.java).setAction(action)

    private fun tell(context: Context) {
        main.removeCallbacks(end)
        val now = session ?: MediaSession(context, "LabBand").also {
            it.setCallback(object : MediaSession.Callback() {
                override fun onPlay() { try { context.startForegroundService(intent(context, PLAY)) } catch (e: IllegalStateException) { Log.w("Studio", "no play", e) } }
                override fun onPause() = Studio.get(context).outside(PAUSE)
                override fun onStop() = Studio.get(context).outside(CLOSE)
                override fun onCustomAction(action: String, extras: Bundle?) = Studio.get(context).outside(action)
            }, main)
            session = it
        }
        now.setMetadata(MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, text.title).build())
        now.setPlaybackState(
            PlaybackState.Builder().setActions(PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_STOP or if (playing) PlaybackState.ACTION_PAUSE else PlaybackState.ACTION_PLAY)
                .addCustomAction(PlaybackState.CustomAction.Builder(CLOSE, text.close, R.drawable.ic_card_close).build())
                .setState(if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1f).build()
        )
        now.isActive = true
    }

    private fun card(context: Context): Notification {
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(CHANNEL, text.song, NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
        fun press(action: String): PendingIntent = intent(context, action).let { if (action == PLAY) PendingIntent.getForegroundService(context, 0, it, PendingIntent.FLAG_IMMUTABLE) else PendingIntent.getService(context, 0, it, PendingIntent.FLAG_IMMUTABLE) }
        fun button(icon: Int, name: String, action: String) = Notification.Action.Builder(Icon.createWithResource(context, icon), name, press(action)).build()
        return Notification.Builder(context, CHANNEL).setSmallIcon(R.drawable.ic_card).setContentTitle(text.title).setContentText("LabBand")
            .setContentIntent(PendingIntent.getActivity(context, 0, context.packageManager.getLaunchIntentForPackage(context.packageName), PendingIntent.FLAG_IMMUTABLE))
            .setDeleteIntent(press(CLOSE)).setVisibility(Notification.VISIBILITY_PUBLIC).setCategory(Notification.CATEGORY_TRANSPORT).setShowWhen(false).setOngoing(playing)
            .addAction(if (playing) button(R.drawable.ic_card_pause, text.pause, PAUSE) else button(R.drawable.ic_card_play, text.play, PLAY))
            .addAction(button(R.drawable.ic_card_close, text.close, CLOSE))
            .setStyle(Notification.MediaStyle().setMediaSession(session?.sessionToken).setShowActionsInCompactView(0, 1))
            .apply { if (!playing) setTimeoutAfter(WAIT) }.build()
    }
}

/** Holds the song while LabBand is not on the screen. The work is in [Card] and [Studio]. */
internal class CardService : Service() {
    override fun onBind(intent: Intent?) = null
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        Card.begin(this, intent?.action == Card.PLAY)
        intent?.action?.let { Studio.get(this).outside(it) }
        return START_NOT_STICKY
    }
    /** The person threw LabBand out of the list of open apps. */
    override fun onTaskRemoved(rootIntent: Intent?) = Studio.get(this).outside(Card.CLOSE)
    override fun onDestroy() = Card.gone(this)
}
