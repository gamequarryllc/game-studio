// Core Haptics patterns for Shear Size (feel spec 4). Each pattern is a list of
// events: type (0 transient, 1 continuous), time, duration, intensity, sharpness.
#import <CoreHaptics/CoreHaptics.h>

static CHHapticEngine *engine = nil;
static BOOL supported = NO;

static void EnsureEngine(void)
{
    if (engine != nil) return;
    supported = [CHHapticEngine capabilitiesForHardware].supportsHaptics;
    if (!supported) return;
    NSError *err = nil;
    engine = [[CHHapticEngine alloc] initAndReturnError:&err];
    if (err != nil) { engine = nil; return; }
    engine.playsHapticsOnly = YES;
    engine.autoShutdownEnabled = YES;
    __weak CHHapticEngine *weakEngine = engine;
    engine.resetHandler = ^{ [weakEngine startAndReturnError:nil]; };
    [engine startAndReturnError:nil];
}

extern "C" {

bool ShearHaptics_Supported(void)
{
    EnsureEngine();
    return supported;
}

// values: count * 5 floats (type, time, duration, intensity, sharpness)
void ShearHaptics_Play(const float *values, int count)
{
    EnsureEngine();
    if (engine == nil || values == NULL || count <= 0) return;
    NSMutableArray *events = [NSMutableArray arrayWithCapacity:count];
    for (int i = 0; i < count; i++)
    {
        const float *v = values + i * 5;
        CHHapticEventParameter *intensity = [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticIntensity value:v[3]];
        CHHapticEventParameter *sharpness = [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticSharpness value:v[4]];
        CHHapticEvent *e;
        if (v[0] < 0.5f)
            e = [[CHHapticEvent alloc] initWithEventType:CHHapticEventTypeHapticTransient parameters:@[intensity, sharpness] relativeTime:v[1]];
        else
            e = [[CHHapticEvent alloc] initWithEventType:CHHapticEventTypeHapticContinuous parameters:@[intensity, sharpness] relativeTime:v[1] duration:v[2]];
        [events addObject:e];
    }
    NSError *err = nil;
    CHHapticPattern *pattern = [[CHHapticPattern alloc] initWithEvents:events parameters:@[] error:&err];
    if (err != nil) return;
    id<CHHapticPatternPlayer> player = [engine createPlayerWithPattern:pattern error:&err];
    if (err != nil) return;
    // It shuts itself down when idle, which it now mostly is.
    if (![engine startAndReturnError:&err]) return;
    [player startAtTime:CHHapticTimeImmediate error:nil];
}

}
