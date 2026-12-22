using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.InputSystem.EnhancedTouch;
using Touch = UnityEngine.InputSystem.EnhancedTouch.Touch;

namespace ShearSize.Play
{
    /// <summary>
    /// Feel spec 2. Left 45% of the screen: a floating stick. Right 55%: look drag.
    /// Keyboard and mouse stand in on desktop. Bots set the values directly.
    /// </summary>
    public sealed class PlayerInput : MonoBehaviour
    {
        public const float StickRadiusPt = 56f, DeadZone = 0.14f, RecentrePt = 70f;
        public const float YawPerPt = 0.22f, PitchPerPt = 0.15f;

        /// <summary>Stick, each axis -1..1 after dead zone and response curve.</summary>
        public Vector2 Move { get; set; }
        /// <summary>Look change this frame in degrees (yaw, pitch).</summary>
        public Vector2 Look { get; set; }
        public bool LookTouchDown { get; private set; }
        public float SinceLookTouch { get; private set; } = 99f;
        public bool LeftHanded;
        /// <summary>Settings: look sensitivity, 0.5 to 2.</summary>
        public static float Sensitivity = 1f;
        /// <summary>For the HUD's stick: where the thumb landed (screen px) and how far it moved (pt).</summary>
        public bool StickActive => stickFinger >= 0;
        public Vector2 StickOrigin => stickOrigin;
        public Vector2 StickOffsetPt { get; private set; }
        /// <summary>Touches that start on a button or panel don't steer.</summary>
        public static System.Func<Vector2, bool> OverUi;
        public bool Scripted; // a bot drives Move and Look

        int stickFinger = -1, lookFinger = -1;
        Vector2 stickOrigin, lastLook;
        float ptScale = 1f;

        void OnEnable() { EnhancedTouchSupport.Enable(); }
        void OnDisable() { EnhancedTouchSupport.Disable(); }

        void Update()
        {
            ptScale = Screen.dpi > 0 ? Screen.dpi / 163f : 1f; // pixels per point, roughly
            if (Scripted) { SinceLookTouch += Time.deltaTime; return; }
            Vector2 move = Vector2.zero, look = Vector2.zero;
            bool lookDown = false;

            foreach (var t in Touch.activeTouches)
            {
                int id = t.finger.index;
                Vector2 p = t.screenPosition;
                bool leftSide = p.x < Screen.width * 0.45f;
                if (LeftHanded) leftSide = p.x > Screen.width * 0.55f;
                if (t.phase == UnityEngine.InputSystem.TouchPhase.Began)
                {
                    if (OverUi != null && OverUi(p)) continue;
                    if (leftSide && stickFinger < 0) { stickFinger = id; stickOrigin = p; }
                    else if (!leftSide && lookFinger < 0) { lookFinger = id; lastLook = p; }
                }
                bool ended = t.phase == UnityEngine.InputSystem.TouchPhase.Ended || t.phase == UnityEngine.InputSystem.TouchPhase.Canceled;
                if (id == stickFinger)
                {
                    if (ended) { stickFinger = -1; StickOffsetPt = Vector2.zero; continue; }
                    Vector2 d = (p - stickOrigin) / ptScale;
                    if (d.magnitude > RecentrePt) { stickOrigin = p - d.normalized * RecentrePt * ptScale; d = d.normalized * RecentrePt; }
                    move = Shape(d / StickRadiusPt);
                    StickOffsetPt = d;
                }
                else if (id == lookFinger)
                {
                    if (ended) { lookFinger = -1; continue; }
                    lookDown = true;
                    Vector2 d = (p - lastLook) / ptScale;
                    lastLook = p;
                    look += new Vector2(d.x * YawPerPt, d.y * PitchPerPt) * Sensitivity;
                }
            }

            // Desktop stand-in.
            var kb = Keyboard.current;
            if (kb != null)
            {
                Vector2 k = new Vector2((kb.dKey.isPressed ? 1 : 0) - (kb.aKey.isPressed ? 1 : 0),
                                        (kb.wKey.isPressed ? 1 : 0) - (kb.sKey.isPressed ? 1 : 0));
                if (k != Vector2.zero) move = Vector2.ClampMagnitude(k, 1f);
            }
            var mouse = Mouse.current;
            if (mouse != null && mouse.rightButton.isPressed)
            {
                lookDown = true;
                look += mouse.delta.ReadValue() * 0.15f;
            }

            Move = move;
            Look = look;
            LookTouchDown = lookDown;
            SinceLookTouch = lookDown ? 0f : SinceLookTouch + Time.deltaTime;
        }

        /// <summary>Dead zone 14%, then response = input^1.5.</summary>
        public static Vector2 Shape(Vector2 v)
        {
            float m = Mathf.Min(1f, v.magnitude);
            if (m < DeadZone) return Vector2.zero;
            float r = Mathf.Pow((m - DeadZone) / (1f - DeadZone), 1.5f);
            return v.normalized * r;
        }
    }
}
