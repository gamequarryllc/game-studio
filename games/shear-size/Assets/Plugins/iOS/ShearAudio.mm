// Is the player already listening to something of their own (music, a podcast)? The game's
// session mixes with it and obeys the silent switch ("Mute Other Audio Sources" is off in
// ProjectSetup.cs, which gives the ambient category), so Music.cs only has to keep quiet.
#import <AVFoundation/AVFoundation.h>

extern "C" bool ShearAudio_OthersPlaying(void)
{
    return [AVAudioSession sharedInstance].secondaryAudioShouldBeSilencedHint;
}
