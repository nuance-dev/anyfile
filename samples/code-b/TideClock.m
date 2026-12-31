#import <Foundation/Foundation.h>

@interface TideClock : NSObject
@property (nonatomic, copy) NSString *harbour;
@property (nonatomic, strong) NSDate *lastHighWater;
- (NSDate *)nextHighWaterAfter:(NSDate *)date;
@end

@implementation TideClock

static const NSTimeInterval kTidalPeriod = 12 * 3600 + 25 * 60 + 14;

- (NSDate *)nextHighWaterAfter:(NSDate *)date {
    NSTimeInterval elapsed = [date timeIntervalSinceDate:self.lastHighWater];
    NSInteger periods = (NSInteger)floor(elapsed / kTidalPeriod) + 1;
    return [self.lastHighWater dateByAddingTimeInterval:periods * kTidalPeriod];
}

@end

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        TideClock *clock = [TideClock new];
        clock.harbour = @"North pier";
        clock.lastHighWater = [NSDate dateWithTimeIntervalSinceNow:-3 * 3600];
        NSLog(@"%@: next high water %@", clock.harbour, [clock nextHighWaterAfter:[NSDate date]]);
    }
    return 0;
}
