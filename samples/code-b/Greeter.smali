.class public Lorg/example/Greeter;
.super Ljava/lang/Object;
.source "Greeter.java"

# instance fields
.field private final name:Ljava/lang/String;

# direct methods
.method public constructor <init>(Ljava/lang/String;)V
    .registers 2
    .param p1, "name"

    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    iput-object p1, p0, Lorg/example/Greeter;->name:Ljava/lang/String;
    return-void
.end method

# virtual methods
.method public greet()V
    .registers 4

    sget-object v0, Ljava/lang/System;->out:Ljava/io/PrintStream;
    const-string v1, "Hello, "
    iget-object v2, p0, Lorg/example/Greeter;->name:Ljava/lang/String;
    invoke-virtual {v1, v2}, Ljava/lang/String;->concat(Ljava/lang/String;)Ljava/lang/String;
    move-result-object v1
    invoke-virtual {v0, v1}, Ljava/io/PrintStream;->println(Ljava/lang/String;)V
    return-void
.end method
