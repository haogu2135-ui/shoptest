# The API remains one deployable service; build it from the authoritative root POM.
FROM maven:3.9-eclipse-temurin-11 AS build
WORKDIR /workspace
COPY pom.xml ./
RUN mvn -B -ntp dependency:go-offline
COPY src ./src
RUN mvn -B -ntp -DskipTests package

FROM eclipse-temurin:11-jre
WORKDIR /app
RUN groupadd --system shoptest && useradd --system --gid shoptest --create-home shoptest \
    && mkdir -p /app/uploads /app/logs && chown shoptest:shoptest /app/uploads /app/logs
COPY --from=build --chown=shoptest:shoptest /workspace/target/shop-0.0.1-SNAPSHOT.jar /app/shop.jar
USER shoptest
EXPOSE 8081
ENV JAVA_OPTS="-Xms128m -Xmx512m -XX:MaxMetaspaceSize=192m -XX:+UseG1GC -XX:+ExitOnOutOfMemoryError -Dfile.encoding=UTF-8"
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar /app/shop.jar"]
