package expo.modules.beatlabdrum

import android.app.Activity
import android.content.Context
import android.content.pm.ActivityInfo
import android.os.Bundle
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener

/**
 * Hooks of the drum module into the app's activity. Expo finds this class by its name and its
 * import of Package; nothing has to be registered by hand.
 */
class BeatlabDrumPackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context?): List<ReactActivityLifecycleListener> =
    listOf(PhoneLandscape)
}

/**
 * Phones play in landscape only, either side up as the phone is held; tablets turn freely. The
 * orientation is set as the activity is created, before its first frame, so a phone never shows
 * the pages upright first. The iPhone gets the same from Info.plist (app.json, ios.infoPlist).
 */
private object PhoneLandscape : ReactActivityLifecycleListener {
  /** Android's own line between phones and tablets: the shortest side of the screen, in dp. */
  private const val TABLET_MIN_DP = 600

  override fun onCreate(activity: Activity?, savedInstanceState: Bundle?) {
    if (activity == null) return
    if (activity.resources.configuration.smallestScreenWidthDp < TABLET_MIN_DP) {
      activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
    }
  }
}
