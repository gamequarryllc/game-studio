// Core Haptics patterns for Shear Size (feel spec 4). Each pattern is a list of
// events: type (0 transient, 1 continuous), time, duration, intensity, sharpness.
#import <CoreHaptics/CoreHaptics.h>
#include <vector>

// The engine shuts itself down when idle, and starting it makes the caller wait: so it is only
// ever touched on a queue of its own, and the game's frame never waits for a tap.
static CHHapticEngine *engine = nil;

static dispatch_queue_t Queue(void)
{
    static dispatch_queue_t queue;
    static dispatch_once_t once;
    dispatch_once(&once, ^{ queue = dispatch_queue_create("shearsize.haptics", DISPATCH_QUEUE_SERIAL); });
    return queue;
}

static void EnsureEngine(void)
{
    if (engine != nil) return;
    NSError *err = nil;
    engine = [[CHHapticEngine alloc] initAndReturnError:&err];
    if (err != nil) { engine = nil; return; }
    engine.playsHapticsOnly = YES;
    engine.autoShutdownEnabled = YES;
    engine.resetHandler = ^{ dispatch_async(Queue(), ^{ [engine startAndReturnError:nil]; }); };
}

static void Play(const std::vector<float> &values)
{
    EnsureEngine();
    if (engine == nil) return;
    size_t count = values.size() / 5;
    NSMutableArray *events = [NSMutableArray arrayWithCapacity:count];
    for (size_t i = 0; i < count; i++)
    {
        const float *v = values.data() + i * 5;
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

extern "C" {

bool ShearHaptics_Supported(void)
{
    static bool supported;
    static dispatch_once_t once;
    dispatch_once(&once, ^{ supported = [CHHapticEngine capabilitiesForHardware].supportsHaptics; });
    return supported;
}

// values: count * 5 floats (type, time, duration, intensity, sharpness)
void ShearHaptics_Play(const float *values, int count)
{
    if (!ShearHaptics_Supported() || values == NULL || count <= 0) return;
    std::vector<float> copy(values, values + count * 5);
    dispatch_async(Queue(), ^{ @autoreleasepool { Play(copy); } });
}

}
