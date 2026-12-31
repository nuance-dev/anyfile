import QtQuick
import QtQuick.Controls

Rectangle {
    id: root
    width: 320; height: 320
    color: "#101418"

    property real target: 21.5

    Dial {
        id: dial
        anchors.centerIn: parent
        width: 240; height: 240
        from: 5; to: 30; stepSize: 0.5
        value: root.target
        onMoved: root.target = value
    }

    Column {
        anchors.centerIn: parent
        Text {
            anchors.horizontalCenter: parent.horizontalCenter
            text: root.target.toFixed(1) + "°"
            color: root.target > 23 ? "#ff8a50" : "#7ec8ff"
            font.pixelSize: 48
            Behavior on color { ColorAnimation { duration: 250 } }
        }
        Text { text: qsTr("Living room"); color: "#8a949e" }
    }
}
