@Entry
@Component
struct Counter {
  @State count: number = 0
  private step: number = 1

  build() {
    Column({ space: 16 }) {
      Text(`${this.count}`)
        .fontSize(72)
        .fontWeight(FontWeight.Bold)
        .fontColor(this.count < 0 ? Color.Red : Color.Black)

      Row({ space: 12 }) {
        Button('Less')
          .onClick(() => { this.count -= this.step })
        Button('More')
          .onClick(() => { this.count += this.step })
      }

      if (this.count === 42) {
        Text('That is the answer.').opacity(0.6)
      }
    }
    .width('100%')
    .height('100%')
    .justifyContent(FlexAlign.Center)
  }
}
