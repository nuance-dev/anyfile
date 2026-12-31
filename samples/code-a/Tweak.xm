// Makes the clock say something friendlier
#import <UIKit/UIKit.h>

static BOOL enabled = YES;

@interface _UIStatusBarStringView : UILabel
@end

%hook _UIStatusBarStringView

- (void)setText:(NSString *)text {
	if (enabled && [text containsString:@":"]) {
		NSInteger hour = [[text componentsSeparatedByString:@":"].firstObject integerValue];
		text = hour < 6 ? @"Go to bed" : text;
	}
	%orig(text);
}

%new
- (void)toggleGreeting {
	enabled = !enabled;
}

%end

%ctor {
	NSDictionary *prefs = [NSDictionary dictionaryWithContentsOfFile:
		@"/var/mobile/Library/Preferences/org.example.clock.plist"];
	enabled = prefs[@"enabled"] ? [prefs[@"enabled"] boolValue] : YES;
	%init;
}
