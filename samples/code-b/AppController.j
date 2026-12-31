@import <Foundation/CPObject.j>
@import <AppKit/AppKit.j>

@implementation AppController : CPObject
{
    CPTextField label;
}

- (void)applicationDidFinishLaunching:(CPNotification)aNotification
{
    var theWindow = [[CPWindow alloc] initWithContentRect:CGRectMakeZero() styleMask:CPBorderlessBridgeWindowMask],
        contentView = [theWindow contentView];

    label = [[CPTextField alloc] initWithFrame:CGRectMakeZero()];
    [label setStringValue:@"Good morning"];
    [label setFont:[CPFont boldSystemFontOfSize:24.0]];
    [label sizeToFit];
    [label setCenter:[contentView center]];

    [contentView addSubview:label];
    [theWindow orderFront:self];
}

@end
