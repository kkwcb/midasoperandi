// In-process WebKit for test hosts that cannot launch a separate WebContent process.
// This is never included in the app bundle.
#import "WebView.h"
#import <WebKit/WebKit.h>
#import <JavaScriptCore/JavaScriptCore.h>

@interface Driver : NSObject <WebFrameLoadDelegate>
@property (copy) void (^send)(NSDictionary *);
@end

@implementation Driver
- (void)webView:(WebView *)webView didCreateJavaScriptContext:(JSContext *)context forFrame:(WebFrame *)frame {
    if (frame != webView.mainFrame) return;
    context[@"subrosaSend"] = self.send;
    [context evaluateScript:@"window.testSounds = []; window.testPreviews = [];"
        "window.webkit = {messageHandlers:{subrosa:{postMessage(message) {"
        "  if (message.action === 'audioPreview') window.testPreviews.push(message.payload.sound);"
        "  subrosaSend(message);"
        "}}}};"
        "window.addEventListener('error', e => window.testError = e.message);"];
}
@end

static WebView *page;
static Driver *driver;
void loadPage(NSURL *url, void (^send)(NSDictionary *)) {
    [NSApplication sharedApplication];
    driver = [Driver new];
    driver.send = send;
    page = [[WebView alloc] initWithFrame:NSMakeRect(0, 0, 1400, 900)];
    page.frameLoadDelegate = driver;
    NSString *html = [NSString stringWithContentsOfURL:url encoding:NSUTF8StringEncoding error:nil];
    [page.mainFrame loadHTMLString:html baseURL:url.URLByDeletingLastPathComponent];
}

void sendResponse(NSDictionary *message) {
    JSContext *context = page.mainFrame.javaScriptContext;
    if ([message[@"sound"] isKindOfClass:NSString.class]) {
        [context[@"testSounds"] invokeMethod:@"push" withArguments:@[message[@"sound"]]];
    }
    [context[@"receiveSubrosa"] callWithArguments:@[message]];
    if (context.exception) NSLog(@"receiveSubrosa failed: %@", context.exception);
}

void resizePage(double width, double height) {
    [page setFrameSize:NSMakeSize(width, height)];
}

BOOL capturePage(NSString *path) {
    NSBitmapImageRep *bitmap = [page bitmapImageRepForCachingDisplayInRect:page.bounds];
    [page cacheDisplayInRect:page.bounds toBitmapImageRep:bitmap];
    return [[bitmap representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:path atomically:YES];
}

NSString *evaluatePage(NSString *expression) {
    JSContext *context = page.mainFrame.javaScriptContext;
    NSString *script = [NSString stringWithFormat:@"JSON.stringify({value:((%@\n) ?? null)})", expression];
    JSValue *result = [context evaluateScript:script];
    if (!context.exception) return result.toString;
    NSDictionary *error = @{@"error":context.exception.toString};
    context.exception = nil;
    return [[NSString alloc] initWithData:[NSJSONSerialization dataWithJSONObject:error options:0 error:nil]
                                 encoding:NSUTF8StringEncoding];
}
