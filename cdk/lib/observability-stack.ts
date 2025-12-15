import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';

export interface ObservabilityStackProps extends cdk.StackProps {
  environment: string;
}

/**
 * CDK Stack for Game Backend Observability Toolkit
 * 
 * Creates:
 * - VPC for networking
 * - ECS Cluster with Fargate
 * - OpenTelemetry Collector service
 * - CloudWatch Log Groups
 * - IAM Roles with least-privilege
 */
export class ObservabilityStack extends cdk.Stack {
  public readonly vpc: ec2.IVpc;
  public readonly cluster: ecs.Cluster;
  public readonly collectorService: ecs.FargateService;

  constructor(scope: Construct, id: string, props: ObservabilityStackProps) {
    super(scope, id, props);

    const { environment } = props;

    // ========================================
    // VPC
    // ========================================
    this.vpc = new ec2.Vpc(this, 'ObservabilityVpc', {
      maxAzs: 2,
      natGateways: 1,
      subnetConfiguration: [
        {
          name: 'Public',
          subnetType: ec2.SubnetType.PUBLIC,
          cidrMask: 24,
        },
        {
          name: 'Private',
          subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS,
          cidrMask: 24,
        },
      ],
    });

    // ========================================
    // ECS Cluster
    // ========================================
    this.cluster = new ecs.Cluster(this, 'ObservabilityCluster', {
      vpc: this.vpc,
      clusterName: `gbo-toolkit-${environment}`,
      containerInsights: true,
    });

    // ========================================
    // CloudWatch Log Group
    // ========================================
    const collectorLogGroup = new logs.LogGroup(this, 'CollectorLogGroup', {
      logGroupName: `/gbo-toolkit/${environment}/otel-collector`,
      retention: logs.RetentionDays.TWO_WEEKS,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    const metricsLogGroup = new logs.LogGroup(this, 'MetricsLogGroup', {
      logGroupName: `/gbo-toolkit/${environment}/metrics`,
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    const tracesLogGroup = new logs.LogGroup(this, 'TracesLogGroup', {
      logGroupName: `/gbo-toolkit/${environment}/traces`,
      retention: logs.RetentionDays.ONE_WEEK,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // ========================================
    // IAM Role for OTEL Collector
    // ========================================
    const collectorTaskRole = new iam.Role(this, 'CollectorTaskRole', {
      assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
      description: 'IAM role for OTEL Collector Fargate task',
    });

    // CloudWatch permissions (least-privilege)
    collectorTaskRole.addToPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: [
          'cloudwatch:PutMetricData',
          'logs:CreateLogStream',
          'logs:PutLogEvents',
          'logs:DescribeLogStreams',
        ],
        resources: [
          collectorLogGroup.logGroupArn,
          metricsLogGroup.logGroupArn,
          tracesLogGroup.logGroupArn,
          `${collectorLogGroup.logGroupArn}:*`,
          `${metricsLogGroup.logGroupArn}:*`,
          `${tracesLogGroup.logGroupArn}:*`,
        ],
      })
    );

    // X-Ray permissions for traces
    collectorTaskRole.addToPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: [
          'xray:PutTraceSegments',
          'xray:PutTelemetryRecords',
          'xray:GetSamplingRules',
          'xray:GetSamplingTargets',
        ],
        resources: ['*'],
      })
    );

    // ========================================
    // Task Execution Role
    // ========================================
    const executionRole = new iam.Role(this, 'CollectorExecutionRole', {
      assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName(
          'service-role/AmazonECSTaskExecutionRolePolicy'
        ),
      ],
    });

    // ========================================
    // Task Definition
    // ========================================
    const taskDefinition = new ecs.FargateTaskDefinition(
      this,
      'CollectorTaskDef',
      {
        memoryLimitMiB: 512,
        cpu: 256,
        taskRole: collectorTaskRole,
        executionRole: executionRole,
      }
    );

    // OTEL Collector container
    const collectorContainer = taskDefinition.addContainer('OtelCollector', {
      image: ecs.ContainerImage.fromRegistry(
        'amazon/aws-otel-collector:latest'
      ),
      logging: ecs.LogDrivers.awsLogs({
        streamPrefix: 'otel-collector',
        logGroup: collectorLogGroup,
      }),
      environment: {
        AWS_REGION: cdk.Stack.of(this).region,
        ENVIRONMENT: environment,
      },
      healthCheck: {
        command: ['CMD', '/healthcheck'],
        interval: cdk.Duration.seconds(30),
        timeout: cdk.Duration.seconds(5),
        retries: 3,
        startPeriod: cdk.Duration.seconds(60),
      },
    });

    // Port mappings
    collectorContainer.addPortMappings(
      { containerPort: 4317, protocol: ecs.Protocol.TCP }, // OTLP gRPC
      { containerPort: 4318, protocol: ecs.Protocol.TCP }, // OTLP HTTP
      { containerPort: 13133, protocol: ecs.Protocol.TCP } // Health check
    );

    // ========================================
    // Security Group
    // ========================================
    const collectorSecurityGroup = new ec2.SecurityGroup(
      this,
      'CollectorSecurityGroup',
      {
        vpc: this.vpc,
        description: 'Security group for OTEL Collector',
        allowAllOutbound: true,
      }
    );

    // Allow inbound on OTLP ports from VPC
    collectorSecurityGroup.addIngressRule(
      ec2.Peer.ipv4(this.vpc.vpcCidrBlock),
      ec2.Port.tcp(4317),
      'OTLP gRPC from VPC'
    );
    collectorSecurityGroup.addIngressRule(
      ec2.Peer.ipv4(this.vpc.vpcCidrBlock),
      ec2.Port.tcp(4318),
      'OTLP HTTP from VPC'
    );

    // ========================================
    // Fargate Service
    // ========================================
    this.collectorService = new ecs.FargateService(this, 'CollectorService', {
      cluster: this.cluster,
      taskDefinition,
      desiredCount: 1,
      serviceName: `otel-collector-${environment}`,
      securityGroups: [collectorSecurityGroup],
      vpcSubnets: {
        subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS,
      },
      enableExecuteCommand: true, // For debugging
    });

    // ========================================
    // Outputs
    // ========================================
    new cdk.CfnOutput(this, 'VpcId', {
      value: this.vpc.vpcId,
      description: 'VPC ID',
    });

    new cdk.CfnOutput(this, 'ClusterArn', {
      value: this.cluster.clusterArn,
      description: 'ECS Cluster ARN',
    });

    new cdk.CfnOutput(this, 'CollectorServiceArn', {
      value: this.collectorService.serviceArn,
      description: 'OTEL Collector Service ARN',
    });

    new cdk.CfnOutput(this, 'MetricsLogGroup', {
      value: metricsLogGroup.logGroupName,
      description: 'CloudWatch Log Group for metrics',
    });

    new cdk.CfnOutput(this, 'TracesLogGroup', {
      value: tracesLogGroup.logGroupName,
      description: 'CloudWatch Log Group for traces',
    });
  }
}
