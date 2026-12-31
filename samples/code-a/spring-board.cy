// Looks around inside a running app
@import com.saurik.substrate.MS

var app = [UIApplication sharedApplication];
var window = app.keyWindow;

function find(view, kind) {
  var found = [];
  if ([view isKindOfClass:kind]) found.push(view);
  for (var child of [view subviews])
    found = found.concat(find(child, kind));
  return found;
}

var labels = find(window, UILabel);
[label.text.toString() for each (label in labels)];

@implementation UILabel (Loud)
- shout {
  [self setText:[self.text uppercaseString]];
}
@end

labels.forEach(function(label) { [label shout]; });
