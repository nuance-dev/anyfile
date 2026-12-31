ThisBuild / scalaVersion := "3.4.2"
ThisBuild / version      := "0.3.0-SNAPSHOT"
ThisBuild / organization := "org.example"

val circeVersion = "0.14.9"

lazy val core = (project in file("core"))
  .settings(
    name := "weather-core",
    libraryDependencies ++= Seq(
      "io.circe"      %% "circe-core"   % circeVersion,
      "io.circe"      %% "circe-parser" % circeVersion,
      "org.scalameta" %% "munit"        % "1.0.0" % Test
    )
  )

lazy val app = (project in file("app"))
  .dependsOn(core)
  .enablePlugins(JavaAppPackaging)
  .settings(
    name := "weather",
    Compile / mainClass := Some("org.example.Main"),
    scalacOptions ++= Seq("-deprecation", "-Wunused:all")
  )
