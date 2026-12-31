#import <AVFoundation/AVFoundation.h>
#include <algorithm>
#include <cmath>
#include <vector>

@interface AudioMeter : NSObject {
    std::vector<float> _history;
}
- (float)levelOfBuffer:(AVAudioPCMBuffer *)buffer;
@end

@implementation AudioMeter

- (float)levelOfBuffer:(AVAudioPCMBuffer *)buffer {
    const float *samples = buffer.floatChannelData[0];
    float sum = 0;
    for (AVAudioFrameCount i = 0; i < buffer.frameLength; ++i) sum += samples[i] * samples[i];

    const float rms = std::sqrt(sum / std::max<AVAudioFrameCount>(1, buffer.frameLength));
    _history.push_back(20.0f * std::log10(rms + 1e-9f));
    if (_history.size() > 60) _history.erase(_history.begin());
    return *std::max_element(_history.begin(), _history.end());
}

@end
