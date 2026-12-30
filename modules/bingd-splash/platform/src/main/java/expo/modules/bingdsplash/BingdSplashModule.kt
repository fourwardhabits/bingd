package expo.modules.bingdsplash

import android.app.Activity
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.window.SplashScreenView
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class BingdSplashModule : Module() {
  private var exit: Exit? = null

  override fun definition() = ModuleDefinition {
    Name("BingdSplash")

    AsyncFunction("waitForExit") { promise: Promise ->
      val activity = appContext.currentActivity
      if (Build.VERSION.SDK_INT < 35 || activity == null || activity.isFinishing || activity.isDestroyed) {
        promise.resolve()
        return@AsyncFunction
      }
      val current = exit ?: Exit().also { next ->
        try {
          next.install(activity)
          exit = next
        } catch (failure: Exception) {
          next.finish()
          throw failure
        }
      }
      current.waitForExit(promise)
    }.runOnQueue(Queues.MAIN)

    // A pause alone needn't remove the splash. On resume we can still
    // observe its detach or the next focused frame.
    OnActivityDestroys {
      exit?.finish()
      exit = null
    }
    OnDestroy {
      Handler(Looper.getMainLooper()).post { exit?.finish() }
    }
  }

  // One launch per activity. No view or activity retained after finish.
  @android.annotation.TargetApi(35)
  private class Exit {
    private var done = false
    private val waiting = mutableListOf<Promise>()
    private var cleanup: (() -> Unit)? = null

    fun waitForExit(promise: Promise) {
      if (done) promise.resolve() else waiting.add(promise)
    }

    fun finish() {
      if (done) return
      done = true
      cleanup?.invoke()
      cleanup = null
      waiting.forEach { it.resolve() }
      waiting.clear()
    }

    // Android attaches its transferred splash to the window decor.
    private fun observeExisting(decor: View): Boolean {
      if (decor !is ViewGroup) return false
      val view = (0 until decor.childCount).map { decor.getChildAt(it) }
        .firstOrNull { it is SplashScreenView } ?: return false
      observeDetach(view)
      return true
    }

    private fun observeDetach(view: View) {
      if (done) return
      val listener = object : View.OnAttachStateChangeListener {
        override fun onViewAttachedToWindow(v: View) {}
        override fun onViewDetachedFromWindow(v: View) = finish()
      }
      cleanup?.invoke()
      cleanup = { view.removeOnAttachStateChangeListener(listener) }
      view.addOnAttachStateChangeListener(listener)
    }

    fun install(activity: Activity) {
      val decor = activity.window.decorView
      if (observeExisting(decor)) return

      // Expo owns the pre-draw hold, platform exit callback and removal.
      // Observe only. The JS side waits for route overrides, never for draw.
      // A foreground activity can gain focus without a window-shown event.
      // Recheck after a focused frame before treating this as a warm window.
      val observer = decor.viewTreeObserver
      var watching = true
      var queued = false
      var afterDraw = false
      val check = Runnable {
        queued = false
        if (watching && decor.hasWindowFocus() && !observeExisting(decor)) finish()
      }
      // Software-rendered windows cannot deliver a frame commit callback.
      val draw = ViewTreeObserver.OnDrawListener {
        if (watching && afterDraw) {
          afterDraw = false
          decor.post(check)
        }
      }
      val focus = ViewTreeObserver.OnWindowFocusChangeListener { focused ->
        if (watching && focused && !queued && !observeExisting(decor)) {
          queued = true
          if (decor.isHardwareAccelerated) {
            decor.viewTreeObserver.registerFrameCommitCallback(check)
          } else {
            afterDraw = true
          }
          decor.invalidate()
        }
      }
      cleanup = {
        watching = false
        val current = decor.viewTreeObserver
        if (current.isAlive) {
          current.removeOnWindowFocusChangeListener(focus)
          current.removeOnDrawListener(draw)
          current.unregisterFrameCommitCallback(check)
        }
        decor.removeCallbacks(check)
      }
      observer.addOnDrawListener(draw)
      observer.addOnWindowFocusChangeListener(focus)
      focus.onWindowFocusChanged(decor.hasWindowFocus())
    }
  }
}
